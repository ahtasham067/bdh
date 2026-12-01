-- Courier sync every 30 minutes, on Supabase's free plan (docs/COURIER.md, "Tracking"): Vercel's free Cron
-- runs only once a day, so the database calls the site itself. pg_cron runs public.run_courier_sync()
-- every 30 minutes; it reads the site's address and the cron secret from Supabase Vault and asks the
-- site's /api/cron/courier-sync (the same endpoint Vercel's daily cron calls) through pg_net, which
-- refreshes the tracking of booked parcels, moves their orders along (On the way, Delivered), retries
-- due automatic bookings and, once a day, the city list.
--
-- Nothing is called until the shop sets the two Vault secrets in its own project (never in a file or a
-- migration; docs/COURIER.md):
--   select vault.create_secret('https://<the site>', 'bdh_site_url');
--   select vault.create_secret('<the CRON_SECRET set in Vercel>', 'bdh_cron_secret');
-- Without them (a local database, CI) the job does nothing.
--
-- Expand only: two extensions, a function and a job.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- One call to the site's sync endpoint; 'skipped' without the Vault secrets, else 'requested' (pg_net
-- sends it in the background and keeps the answer in net._http_response for a while).
create or replace function public.run_courier_sync()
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
    url := rtrim(btrim(v_url), '/') || '/api/cron/courier-sync',
    headers := jsonb_build_object('Authorization', 'Bearer ' || btrim(v_secret)),
    timeout_milliseconds := 120000
  );
  return 'requested';
end;
$$;

revoke all on function public.run_courier_sync() from public, anon, authenticated;

-- Every 30 minutes (scheduled again under the same name if it exists).
select cron.schedule('bdh-courier-sync', '*/30 * * * *', 'select public.run_courier_sync()');
