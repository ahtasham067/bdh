-- The 30-minute courier sync (20261202000002_courier_sync_schedule): pg_cron runs run_courier_sync(),
-- which calls the site only once the shop's Vault secrets are set. Without them (this database) it does
-- nothing; the secret set here is this test's own, gone with the rollback.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select is((select schedule from cron.job where jobname = 'bdh-courier-sync'), '*/30 * * * *', 'the sync is scheduled every 30 minutes');
select is((select command from cron.job where jobname = 'bdh-courier-sync'), 'select public.run_courier_sync()', 'it runs run_courier_sync()');
select ok(not has_function_privilege('anon', 'public.run_courier_sync()', 'execute'), 'anon cannot run it');
select ok(not has_function_privilege('authenticated', 'public.run_courier_sync()', 'execute'), 'authenticated cannot run it');

select is(public.run_courier_sync(), 'skipped', 'without the Vault secrets nothing is called');
select vault.create_secret('https://shop.example.test', 'bdh_site_url');
select is(public.run_courier_sync(), 'skipped', 'nor with only the address');
select vault.create_secret('test-only-cron-secret', 'bdh_cron_secret'); -- gitleaks:allow (a test value)
select is(public.run_courier_sync(), 'requested', 'with both, the site is asked (pg_net, in the background)');

select * from finish();
rollback;
