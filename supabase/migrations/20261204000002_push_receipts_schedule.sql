-- Push receipts every 30 minutes (docs/PUSH.md), like the courier sync (20261202000002): Expo keeps a
-- push's receipt for about a day, and Vercel's free Cron runs only once a day, so the database calls the
-- site itself. pg_cron runs public.run_push_receipts() every 30 minutes; it reads the site's address and
-- the cron secret from Supabase Vault (the same two secrets as the courier sync) and asks the site's
-- /api/cron/push-receipts (the same endpoint Vercel's daily cron calls) through pg_net. The site reads
-- Expo's receipts for pushes sent at least 15 minutes earlier, and removes the phones Expo says are no
-- longer registered (DeviceNotRegistered).
--
-- Without the Vault secrets (a local database, CI) the job does nothing.
--
-- Expand only: a function and a job (the extensions exist since 20261202000002).

create or replace function public.run_push_receipts()
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'bdh_site_url' limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'bdh_cron_secret' limit 1;
  if coalesce(btrim(v_url), '') = '' or coalesce(btrim(v_secret), '') = '' then
    return 'skipped';
  end if;
  perform net.http_get(
    url := rtrim(btrim(v_url), '/') || '/api/cron/push-receipts',
    headers := jsonb_build_object('Authorization', 'Bearer ' || btrim(v_secret)),
    timeout_milliseconds := 60000
  );
  return 'requested';
end;
$$;

revoke all on function public.run_push_receipts() from public, anon, authenticated;

-- Every 30 minutes, at :15 and :45 (the courier sync runs at :00 and :30).
select cron.schedule('bdh-push-receipts', '15,45 * * * *', 'select public.run_push_receipts()');
