-- Idempotent order placement (20261123000002_order_requests): one claim per caller and key. The same body
-- gets the kept answer, another body (or endpoint) is refused, a claim being worked on waits until its
-- lock runs out, an order placed for a claim is recorded on it in the same transaction, and claims go
-- after a day. Server-only, like every table.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- Server-only.
select ok((select relrowsecurity from pg_class where oid = 'public.order_requests'::regclass), 'order_requests has RLS on');
select ok(
  not has_table_privilege('anon', 'public.order_requests', 'select') and not has_table_privilege('authenticated', 'public.order_requests', 'select'),
  'the browser roles cannot read it'
);
select ok(
  not has_function_privilege('anon', 'public.claim_order_request(text, uuid, text, text, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.claim_order_request(text, uuid, text, text, integer)', 'execute')
  and not has_function_privilege('anon', 'public.create_order_for_request(text, uuid, text, bigint, jsonb, jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.expire_order_requests()', 'execute'),
  'nor claim keys, place orders through them or expire them'
);
select ok(
  has_function_privilege('service_role', 'public.claim_order_request(text, uuid, text, text, integer)', 'execute')
  and has_function_privilege('service_role', 'public.create_order_for_request(text, uuid, text, bigint, jsonb, jsonb, jsonb)', 'execute')
  and has_function_privilege('service_role', 'public.expire_order_requests()', 'execute'),
  'the backend can'
);

-- A new key, then the same key again.
select is(
  public.claim_order_request('user:9801', 'a1111111-1111-4111-8111-111111111111', 'orders', repeat('a', 64), 900) ->> 'result',
  'claimed', 'a new key is claimed'
);
select is(
  (select row(status, scope, locked_until > created_at)::text from public.order_requests where actor = 'user:9801' and key = 'a1111111-1111-4111-8111-111111111111'),
  '(processing,orders,t)', 'and held while its request runs'
);
select is(
  public.claim_order_request('user:9801', 'a1111111-1111-4111-8111-111111111111', 'orders', repeat('a', 64), 900) ->> 'result',
  'in_progress', 'the same key and body meanwhile: still in progress'
);
select is(
  public.claim_order_request('user:9801', 'a1111111-1111-4111-8111-111111111111', 'orders', repeat('b', 64), 900) ->> 'result',
  'mismatch', 'another body: refused'
);
select is(
  public.claim_order_request('user:9801', 'a1111111-1111-4111-8111-111111111111', 'payments_start', repeat('a', 64), 900) ->> 'result',
  'mismatch', 'the other endpoint: refused'
);
select is(
  public.claim_order_request('user:9802', 'a1111111-1111-4111-8111-111111111111', 'orders', repeat('a', 64), 900) ->> 'result',
  'claimed', 'another caller with the same key has a claim of its own'
);

-- Answered: the kept answer, again and again.
update public.order_requests
set status = 'done', response_status = 201, response = '{"orderId": "77"}', completed_at = now() at time zone 'utc'
where actor = 'user:9801' and key = 'a1111111-1111-4111-8111-111111111111';
select is(
  public.claim_order_request('user:9801', 'a1111111-1111-4111-8111-111111111111', 'orders', repeat('a', 64), 900),
  '{"result": "replay", "status": 201, "response": {"orderId": "77"}, "guest_token_cipher": null}'::jsonb,
  'answered: the kept answer'
);
select is(
  public.claim_order_request('user:9801', 'a1111111-1111-4111-8111-111111111111', 'orders', repeat('b', 64), 900) ->> 'result',
  'mismatch', 'and still refused with another body'
);

-- A lock that ran out without an order: taken over.
select is(
  public.claim_order_request('user:9801', 'b2222222-2222-4222-8222-222222222222', 'orders', repeat('c', 64), 900) ->> 'result',
  'claimed', 'another key'
);
update public.order_requests set locked_until = (now() at time zone 'utc') - interval '1 second'
where actor = 'user:9801' and key = 'b2222222-2222-4222-8222-222222222222';
select is(
  public.claim_order_request('user:9801', 'b2222222-2222-4222-8222-222222222222', 'orders', repeat('c', 64), 900) ->> 'result',
  'claimed', 'whose request stopped without an order: claimed again once its lock runs out'
);
select ok(
  (select locked_until > now() at time zone 'utc' from public.order_requests where actor = 'user:9801' and key = 'b2222222-2222-4222-8222-222222222222'),
  'and held again'
);

-- A day old: gone, whatever it held.
update public.order_requests set created_at = (now() at time zone 'utc') - interval '25 hours'
where actor = 'user:9801' and key = 'a1111111-1111-4111-8111-111111111111';
select is(
  public.claim_order_request('user:9801', 'a1111111-1111-4111-8111-111111111111', 'orders', repeat('b', 64), 900) ->> 'result',
  'claimed', 'a day-old key is new again, whatever its body'
);

-- An order placed for a claim is recorded on it in the same transaction.
insert into public.categories (id, name) values (9801, 'pgtap requests');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values (9801, 9801, 'pgtap sharpener', 40, 20, 100);
insert into public.users (id, email, name) values (9801, 'pgtap-requests@example.com', 'Pg Requests');

select is(
  public.claim_order_request('guest:' || repeat('d', 64), 'c3333333-3333-4333-8333-333333333333', 'orders', repeat('e', 64), 900) ->> 'result',
  'claimed', 'a guest claims a key'
);
create temporary table pgtap_placed as
select public.create_order_for_request(
  'guest:' || repeat('d', 64), 'c3333333-3333-4333-8333-333333333333', 'v1.aaaa.bbbb.cccc',
  null,
  '{"status": "pending", "payment_method": "cod", "delivery_slot": "x", "subtotal": "40.00", "delivery_charges": "0.00", "total": "40.00",
    "guest_token_hash": "pgtap"}'::jsonb,
  '[{"product_id": 9801, "name": "pgtap sharpener", "price": "40.00", "image": null, "quantity": 1}]'::jsonb,
  '{"name": "Guest", "phone": "03001234567", "address": "House 1, Street 2, Sahiwal"}'::jsonb
) as result;
select ok((select result ? 'order_id' from pgtap_placed), 'the order is placed');
select is(
  (select row(order_id, guest_token_cipher, status)::text from public.order_requests where key = 'c3333333-3333-4333-8333-333333333333'),
  (select row((result ->> 'order_id')::bigint, 'v1.aaaa.bbbb.cccc', 'processing')::text from pgtap_placed),
  'and recorded on its claim with the sealed token, before any answer is kept'
);
select is(
  public.claim_order_request('guest:' || repeat('d', 64), 'c3333333-3333-4333-8333-333333333333', 'orders', repeat('e', 64), 900),
  (select jsonb_build_object('result', 'recovered', 'order_id', (result ->> 'order_id')::bigint, 'guest_token_cipher', 'v1.aaaa.bbbb.cccc') from pgtap_placed),
  'so a retry finds the order even when its answer was lost'
);
select is(
  (select stock from public.products where id = 9801), 99, 'its stock taken once'
);

-- Without a claim: create_order as it is.
select ok(
  public.create_order_for_request(
    'user:9801', 'd4444444-4444-4444-8444-444444444444', null, 9801,
    '{"status": "pending", "payment_method": "cod", "delivery_slot": "x", "subtotal": "40.00", "delivery_charges": "0.00", "total": "40.00"}'::jsonb,
    '[{"product_id": 9801, "name": "pgtap sharpener", "price": "40.00", "image": null, "quantity": 1}]'::jsonb,
    null
  ) ? 'order_id',
  'without a claim the order is placed all the same'
);
select is((select count(*)::int from public.order_requests where key = 'd4444444-4444-4444-8444-444444444444'), 0, 'and no claim appears');

-- What a row may hold.
select throws_ok(
  $$ insert into public.order_requests (actor, key, scope, request_hash, locked_until)
     values ('admin:1', 'e5555555-5555-4555-8555-555555555555', 'orders', repeat('a', 64), now()) $$,
  '23514', null, 'only customers and guests hold keys'
);
select throws_ok(
  $$ insert into public.order_requests (actor, key, scope, request_hash, locked_until)
     values ('user:9801', 'e5555555-5555-4555-8555-555555555555', 'products', repeat('a', 64), now()) $$,
  '23514', null, 'for the two endpoints only'
);
select throws_ok(
  $$ insert into public.order_requests (actor, key, scope, request_hash, locked_until)
     values ('user:9801', 'e5555555-5555-4555-8555-555555555555', 'orders', 'the body itself', now()) $$,
  '23514', null, 'the request is kept as its SHA-256 only'
);
select throws_ok(
  $$ update public.order_requests set status = 'done' where actor = 'user:9801' and key = 'b2222222-2222-4222-8222-222222222222' $$,
  '23514', null, 'a claim is done only with its answer'
);
select throws_ok(
  $$ update public.order_requests set guest_token_cipher = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'
     where actor = 'user:9801' and key = 'b2222222-2222-4222-8222-222222222222' $$,
  '23514', null, 'a guest token is kept only sealed'
);

-- The daily cron.
update public.order_requests set created_at = (now() at time zone 'utc') - interval '25 hours'
where actor = 'user:9802' and key = 'a1111111-1111-4111-8111-111111111111';
select ok(public.expire_order_requests() >= 1, 'the cron deletes the claims older than a day');
select is(
  (select count(*)::int from public.order_requests where actor = 'user:9802' and key = 'a1111111-1111-4111-8111-111111111111'), 0, 'that one is gone'
);
select is(
  (select count(*)::int from public.order_requests where actor = 'user:9801' and key in ('a1111111-1111-4111-8111-111111111111', 'b2222222-2222-4222-8222-222222222222')),
  2, 'the newer ones stay'
);

select * from finish();
rollback;
