-- The 30-minute push receipt check (20261204000002_push_receipts_schedule): pg_cron runs
-- run_push_receipts(), which calls the site only once the shop's Vault secrets are set. Without them
-- (this database) it does nothing; the secrets set here are this test's own, gone with the rollback.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select is((select schedule from cron.job where jobname = 'bdh-push-receipts'), '15,45 * * * *', 'the check is scheduled every 30 minutes');
select is((select command from cron.job where jobname = 'bdh-push-receipts'), 'select public.run_push_receipts()', 'it runs run_push_receipts()');
select ok(not has_function_privilege('anon', 'public.run_push_receipts()', 'execute'), 'anon cannot run it');
select ok(not has_function_privilege('authenticated', 'public.run_push_receipts()', 'execute'), 'authenticated cannot run it');

select is(public.run_push_receipts(), 'skipped', 'without the Vault secrets nothing is called');
select vault.create_secret('https://shop.example.test', 'bdh_site_url');
select is(public.run_push_receipts(), 'skipped', 'nor with only the address');
select vault.create_secret('test-only-cron-secret', 'bdh_cron_secret'); -- gitleaks:allow (a test value)
select is(public.run_push_receipts(), 'requested', 'with both, the site is asked (pg_net, in the background)');

select * from finish();
rollback;
