-- Columns the new backend needs (plan sections 6 and 7). All nullable, so the Rails app keeps working
-- on this database until it is removed.

-- Direct Cloudinary URLs replace Active Storage attachments.
alter table public.products
  add column image_file_url text,
  add column image_file_public_id text;

alter table public.categories
  add column image_url text,
  add column image_public_id text;

-- Supabase Auth identities; auth_email is the address registered with Supabase Auth, which can be
-- synthetic (admins, and customers whose email Supabase Auth rejects or already holds).
alter table public.users
  add column auth_user_id uuid unique references auth.users (id) on delete set null,
  add column auth_email text;

alter table public.admin_users
  add column auth_user_id uuid unique references auth.users (id) on delete set null,
  add column auth_email text;

-- Rails blob redirect URLs (still stored in old order items and carts) mapped to the direct URL.
create table public.legacy_image_urls (
  signed_id text primary key,
  blob_id bigint not null,
  url text not null
);

alter table public.legacy_image_urls enable row level security;
