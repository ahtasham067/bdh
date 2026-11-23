-- Account closing ("Delete my account", the mobile app's contract, milestone M0c). A customer closes
-- their own account with their password (DELETE /api/account, or the /account/delete page). It is
-- disabled, not deleted (owner's decision, 20 November 2026): `disabled_at` is set, and the email and
-- phone are freed for a new account in the same statement. The email becomes a placeholder nobody can
-- type or guess (`disabled-<id>-<random>@<internal domain>`, from lib/server/auth-emails.ts), the phone
-- and the Supabase Auth address (`auth_email`) are cleared. The backend then ends every session and
-- bans the Auth login (lib/server/backend/accounts.ts). The name, the saved addresses and the orders,
-- with the details saved with each, stay. There is no way back.
--
-- Expand only: a new nullable column, a check every existing row passes (none is closed) and a new
-- function, server-only. The code already live reads none of it.

alter table public.users add column disabled_at timestamp without time zone;

-- A closed account keeps no phone and no login address, whatever writes it later.
alter table public.users add constraint users_closed_check
  check (disabled_at is null or (phone_number is null and auth_email is null));

-- Closes p_user_id's account with p_email as its placeholder. Returns {closed: true, auth_user_id} (the
-- Auth user to sign out, free and ban), or {closed: false} when there is nothing to close (no such
-- account, or one already closed, for instance by a request at the same time). The row's lock makes two
-- closes wait for each other, so only one counts.
-- Milestone M0d (push notifications) deletes the account's push devices here too, in this transaction.
create or replace function public.close_customer_account(p_user_id bigint, p_email text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_auth_user_id uuid;
begin
  if p_email is null or p_email not like 'disabled-' || p_user_id || '-%@%' then
    raise exception 'close_customer_account: the placeholder must look like disabled-<id>-<random>@<domain>'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.users
  set disabled_at = now() at time zone 'utc', email = p_email, phone_number = null, auth_email = null
  where id = p_user_id and disabled_at is null
  returning auth_user_id into v_auth_user_id;
  if not found then
    return jsonb_build_object('closed', false);
  end if;

  return jsonb_build_object('closed', true, 'auth_user_id', v_auth_user_id);
end
$$;

revoke all on function public.close_customer_account(bigint, text) from public, anon, authenticated;
grant execute on function public.close_customer_account(bigint, text) to service_role;

-- Rollback (by hand, only once no code calls it or reads the column; closed accounts keep their
-- placeholder email and stay unable to log in):
--   drop function public.close_customer_account(bigint, text);
--   alter table public.users drop constraint users_closed_check;
--   alter table public.users drop column disabled_at;
