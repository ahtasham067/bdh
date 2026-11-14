-- Nothing Rails-only is left in the schema: Active Storage, the Rails bookkeeping tables and the
-- password digests and reset tokens that Supabase Auth replaced.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

select hasnt_table('public', 'active_storage_blobs', 'no Active Storage blobs');
select hasnt_table('public', 'active_storage_attachments', 'no Active Storage attachments');
select hasnt_table('public', 'active_storage_variant_records', 'no Active Storage variants');
select hasnt_table('public', 'legacy_image_urls', 'no Rails blob URL mapping');
select hasnt_table('public', 'schema_migrations', 'no Rails migration history');
select hasnt_table('public', 'ar_internal_metadata', 'no Active Record metadata');

select hasnt_column('public', 'users', 'password_digest', 'customers have no password digest');
select hasnt_column('public', 'users', 'reset_password_token', 'customers have no Rails reset token');
select hasnt_column('public', 'users', 'reset_password_sent_at', 'customers have no Rails reset timestamp');
select hasnt_column('public', 'admin_users', 'password_digest', 'admins have no password digest');

-- Each account links to at most one Supabase Auth identity, and each identity to one account.
select ok(
  (select count(*) = 1 from pg_indexes where schemaname = 'public' and tablename = 'users' and indexdef like 'CREATE UNIQUE INDEX % (auth_user_id)'),
  'users.auth_user_id is unique'
);
select ok(
  (select count(*) = 1 from pg_indexes where schemaname = 'public' and tablename = 'admin_users' and indexdef like 'CREATE UNIQUE INDEX % (auth_user_id)'),
  'admin_users.auth_user_id is unique'
);

select * from finish();
rollback;
