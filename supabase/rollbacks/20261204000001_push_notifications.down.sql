-- Rollback of 20261204000001_push_notifications.sql, run by hand only once the code that reads it is gone.
-- The registered phones, their guest-order subscriptions and the record of pushes sent are lost (the app
-- registers its phones again once push is back); close_customer_account goes back to its M0c body.
begin;

drop table if exists public.push_messages;
drop table if exists public.push_order_subscriptions;
drop table if exists public.push_devices;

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

commit;
