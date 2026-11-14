-- Rails is gone: drop what only the Rails app used. Images live in the URL columns (0003),
-- credentials and password resets in Supabase Auth, and the Supabase CLI keeps its own migration
-- history (supabase_migrations.schema_migrations). No view or function references these objects.

-- Active Storage (attachments are replaced by products.image_file_url / categories.image_url).
drop table public.active_storage_variant_records;
drop table public.active_storage_attachments;
drop table public.active_storage_blobs;

-- Rails blob URLs mapped to direct URLs for the production cutover; never used.
drop table public.legacy_image_urls;

-- Rails bookkeeping.
drop table public.schema_migrations;
drop table public.ar_internal_metadata;

-- has_secure_password digests and Rails' reset tokens (the unique index goes with the column).
alter table public.users
  drop column password_digest,
  drop column reset_password_token,
  drop column reset_password_sent_at;

alter table public.admin_users
  drop column password_digest;
