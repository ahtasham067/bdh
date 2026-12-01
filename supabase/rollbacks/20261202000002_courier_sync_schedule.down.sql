-- Rollback of 20261202000002_courier_sync_schedule.sql: the 30-minute courier sync stops (Vercel's daily
-- cron still runs). The extensions stay (other jobs may use them); the Vault secrets are the shop's own.
begin;

select cron.unschedule('bdh-courier-sync') where exists (select 1 from cron.job where jobname = 'bdh-courier-sync');
drop function if exists public.run_courier_sync();

commit;
