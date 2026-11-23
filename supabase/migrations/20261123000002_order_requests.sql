-- Idempotent order placement (the mobile app's contract, milestone M0b). The app sends an
-- `Idempotency-Key` header (a UUID v4) with POST /api/orders and POST /api/payments/start, the same one on
-- every retry of a tap. The route handler claims the key here before its rate limit and the backend
-- call (lib/server/idempotency.ts): the same key with the same body gets the first answer again (the same
-- order, no second order or WhatsApp message), the same key with another body is refused, and a key
-- still being worked on answers 409.
--
-- One row per caller and key. The actor is `user:<id>` for a customer and `guest:<sha256 hex>` for a guest
-- (of the phone for an order, of the order link's token for a payment). The answer is kept without its
-- guest token, which is stored only encrypted (AES-256-GCM with IDEMPOTENCY_SECRET). An order is recorded
-- on its claim in the same transaction as the order itself (create_order_for_request), so a retry finds
-- it even when the first answer was lost. Rows older than a day count as gone and are deleted by the daily
-- cron (/api/cron/idempotency-expire).
--
-- Expand only: a new table and new functions, server-only (RLS on with no policies, no grants for
-- anon/authenticated). Nothing the live code uses changes.

create table public.order_requests (
  actor text not null,
  key uuid not null,
  scope text not null,
  request_hash text not null,
  status text not null default 'processing',
  response_status smallint,
  response jsonb,
  guest_token_cipher text,
  order_id bigint references public.orders (id) on delete cascade,
  created_at timestamp without time zone not null default (now() at time zone 'utc'),
  locked_until timestamp without time zone not null,
  completed_at timestamp without time zone,
  primary key (actor, key),
  constraint order_requests_actor_check check (actor ~ '^(user:[1-9][0-9]{0,18}|guest:[0-9a-f]{64})$'),
  constraint order_requests_scope_check check (scope in ('orders', 'payments_start')),
  constraint order_requests_request_hash_check check (request_hash ~ '^[0-9a-f]{64}$'),
  constraint order_requests_status_check check (status in ('processing', 'done')),
  constraint order_requests_done_check
    check (status = 'processing' or (response_status between 200 and 299 and response is not null and completed_at is not null)),
  constraint order_requests_guest_token_cipher_check
    check (guest_token_cipher is null or (char_length(guest_token_cipher) <= 200 and guest_token_cipher ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'))
);

create index index_order_requests_on_created_at on public.order_requests (created_at);

alter table public.order_requests enable row level security;
revoke all on public.order_requests from anon, authenticated;
grant select, insert, update, delete on public.order_requests to service_role;

-- Claims p_key for p_actor, or says why not. Returns {result} with:
--   claimed      the caller goes ahead (a new key, an expired one, or one whose lock ran out without an order);
--   replay       done before with the same body: {status, response, guest_token_cipher} to answer again;
--   recovered    an order was placed for it but its answer never got stored: {order_id, guest_token_cipher};
--   in_progress  another request with this key is still being worked on (locked_until not yet passed);
--   mismatch     the key was used with another body (or for the other endpoint).
-- The row lock makes concurrent claims of one key wait for each other, so only one goes ahead.
create or replace function public.claim_order_request(p_actor text, p_key uuid, p_scope text, p_request_hash text, p_lock_seconds integer)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'utc';
  v_row public.order_requests%rowtype;
begin
  -- A day old: gone, whatever it held.
  delete from public.order_requests where actor = p_actor and key = p_key and created_at < v_now - interval '24 hours';

  insert into public.order_requests (actor, key, scope, request_hash, status, created_at, locked_until)
  values (p_actor, p_key, p_scope, p_request_hash, 'processing', v_now, v_now + make_interval(secs => p_lock_seconds))
  on conflict (actor, key) do nothing;
  if found then
    return jsonb_build_object('result', 'claimed');
  end if;

  select * into v_row from public.order_requests where actor = p_actor and key = p_key for update;
  if not found then
    -- Deleted between the insert and the select (the cron): claim it now.
    insert into public.order_requests (actor, key, scope, request_hash, status, created_at, locked_until)
    values (p_actor, p_key, p_scope, p_request_hash, 'processing', v_now, v_now + make_interval(secs => p_lock_seconds));
    return jsonb_build_object('result', 'claimed');
  end if;
  if v_row.request_hash <> p_request_hash or v_row.scope <> p_scope then
    return jsonb_build_object('result', 'mismatch');
  end if;
  if v_row.status = 'done' then
    return jsonb_build_object('result', 'replay', 'status', v_row.response_status, 'response', v_row.response,
      'guest_token_cipher', v_row.guest_token_cipher);
  end if;
  if v_row.order_id is not null then
    return jsonb_build_object('result', 'recovered', 'order_id', v_row.order_id, 'guest_token_cipher', v_row.guest_token_cipher);
  end if;
  if v_row.locked_until > v_now then
    return jsonb_build_object('result', 'in_progress');
  end if;
  -- The request that claimed it stopped without an order (it crashed, or failed in an unknown way):
  -- this one takes over.
  update public.order_requests set locked_until = v_now + make_interval(secs => p_lock_seconds)
  where actor = p_actor and key = p_key;
  return jsonb_build_object('result', 'claimed');
end
$$;

-- create_order for a request that claimed an Idempotency-Key: the order and its claim's order_id (with
-- the sealed guest token) are written in one transaction, so a retry finds the order even if the answer
-- is lost. Without a matching claim it is create_order as it is.
create or replace function public.create_order_for_request(
  p_actor text, p_key uuid, p_guest_token_cipher text,
  p_user_id bigint, p_order jsonb, p_items jsonb, p_address jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_result jsonb := public.create_order(p_user_id, p_order, p_items, p_address);
begin
  if v_result ? 'order_id' then
    update public.order_requests
    set order_id = (v_result ->> 'order_id')::bigint, guest_token_cipher = p_guest_token_cipher
    where actor = p_actor and key = p_key and scope = 'orders' and status = 'processing' and order_id is null;
  end if;
  return v_result;
end
$$;

-- The daily cron: rows older than a day go (their answers and sealed tokens with them). Returns how many.
create or replace function public.expire_order_requests()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.order_requests where created_at < (now() at time zone 'utc') - interval '24 hours';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end
$$;

revoke all on function public.claim_order_request(text, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_order_request(text, uuid, text, text, integer) to service_role;
revoke all on function public.create_order_for_request(text, uuid, text, bigint, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_order_for_request(text, uuid, text, bigint, jsonb, jsonb, jsonb) to service_role;
revoke all on function public.expire_order_requests() from public, anon, authenticated;
grant execute on function public.expire_order_requests() to service_role;

-- Rollback (by hand, only once no code calls these):
--   drop function public.expire_order_requests();
--   drop function public.create_order_for_request(text, uuid, text, bigint, jsonb, jsonb, jsonb);
--   drop function public.claim_order_request(text, uuid, text, text, integer);
--   drop table public.order_requests;
