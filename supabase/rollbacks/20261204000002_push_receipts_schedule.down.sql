-- Rollback of 20261204000002_push_receipts_schedule.sql: the 30-minute push receipt check stops (Vercel's
-- daily cron still runs). The extensions stay (other jobs use them); the Vault secrets are the shop's own.
begin;

select cron.unschedule('bdh-push-receipts') where exists (select 1 from cron.job where jobname = 'bdh-push-receipts');
drop function if exists public.run_push_receipts();

commit;
