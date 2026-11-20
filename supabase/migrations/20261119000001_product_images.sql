-- Several images per product, at most 5, exactly one of them the cover (lib/product-images.ts).
--
-- Why a table: the database itself keeps the limit and the single cover, and every image keeps its
-- own Cloudinary public_id (deletes, the shared-image check). products.image_file_url and
-- image_file_public_id stay, as a mirror of the cover, so everything that reads them (the views,
-- serializers, cards, cart and order snapshots, sitemap, the workbook, the purge) and the code already
-- deployed keep working unchanged: expand only.
--
--   product_images_before_insert  the 5-image limit (the product row locked), the position, the
--                                 first image becomes the cover
--   product_images_settle         (deferred to the end of the transaction) a product with images
--                                 always has a cover (the lowest position), mirrored to products
--   products_image_to_gallery     the old single-image writes (the form's product[image_file], the
--                                 workbook import, the seed) create, replace or remove the cover row
--   product_image_add / _set_cover / _delete
--                                 the admin's changes, each checking the acting admin's right
--                                 (admin_can_edit_products, the product.update rule of
--                                 lib/admin-permissions.ts)
--
-- Backfill: every product with a Cloudinary picture gets it as image 1 and cover. A product whose only
-- picture is the old Rails `image` path keeps showing it (the serializer's fallback); it becomes a row
-- the first time an image is added. Rollback: supabase/rollbacks/20261119000001_product_images.down.sql.

create table public.product_images (
  id bigserial primary key,
  product_id bigint not null references public.products (id) on delete cascade,
  url text not null check (char_length(url) between 1 and 2000),
  public_id text check (public_id is null or char_length(public_id) <= 500),
  position integer not null check (position >= 1),
  is_cover boolean not null default false,
  created_at timestamp(6) without time zone not null default (now() at time zone 'utc')
);

create unique index index_product_images_on_product_and_position on public.product_images (product_id, position);
-- At most one cover per product; at least one is kept by product_images_settle.
create unique index index_product_images_one_cover on public.product_images (product_id) where is_cover;
create index index_product_images_on_public_id on public.product_images (public_id) where public_id is not null;

alter table public.product_images enable row level security;
revoke all on public.product_images from anon, authenticated;
revoke all on sequence public.product_images_id_seq from anon, authenticated;
grant select, insert, update, delete on public.product_images to service_role;
grant usage, select on sequence public.product_images_id_seq to service_role;

-- The limit, the position (after the last one, so images keep their upload order) and the first cover.
create function public.product_images_before_insert() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
  v_last integer;
  v_has_cover boolean;
begin
  -- Two uploads at once can't both pass the count.
  perform 1 from public.products where id = new.product_id for update;
  select count(*), coalesce(max(position), 0), coalesce(bool_or(is_cover), false)
    into v_count, v_last, v_has_cover
    from public.product_images
   where product_id = new.product_id;
  if v_count >= 5 then
    raise exception 'A product can have at most 5 images.' using errcode = 'check_violation';
  end if;
  new.position := v_last + 1;
  -- The first image is the cover; later ones become it only through product_image_set_cover.
  new.is_cover := not v_has_cover;
  return new;
end;
$$;

create trigger product_images_before_insert
  before insert on public.product_images
  for each row execute function public.product_images_before_insert();

-- At the end of the transaction: a product with images has a cover (the lowest position when its cover
-- went), and products holds the cover's address (null without images).
create function public.product_images_settle() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_product bigint := coalesce(new.product_id, old.product_id);
  v_url text;
  v_public_id text;
begin
  if not exists (select 1 from public.products where id = v_product) then
    return null; -- the product itself was deleted (the images went with it)
  end if;
  if not exists (select 1 from public.product_images where product_id = v_product and is_cover) then
    update public.product_images
       set is_cover = true
     where id = (select id from public.product_images where product_id = v_product order by position limit 1);
  end if;
  select url, public_id into v_url, v_public_id
    from public.product_images
   where product_id = v_product and is_cover;
  update public.products
     set image_file_url = v_url, image_file_public_id = v_public_id
   where id = v_product
     and (image_file_url is distinct from v_url or image_file_public_id is distinct from v_public_id);
  return null;
end;
$$;

create constraint trigger product_images_settle
  after insert or update or delete on public.product_images
  deferrable initially deferred
  for each row execute function public.product_images_settle();

-- The old single-image writes (a statement on products, not this file's own mirror) keep the cover row
-- in step: a new address replaces the cover's (or becomes the first image), none removes the cover.
create function public.products_image_to_gallery() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return null; -- product_images_settle's own mirror
  end if;
  if tg_op = 'UPDATE'
     and new.image_file_url is not distinct from old.image_file_url
     and new.image_file_public_id is not distinct from old.image_file_public_id then
    return null;
  end if;
  if new.image_file_url is null then
    delete from public.product_images where product_id = new.id and is_cover;
  elsif exists (select 1 from public.product_images where product_id = new.id and is_cover) then
    update public.product_images
       set url = new.image_file_url, public_id = new.image_file_public_id
     where product_id = new.id and is_cover;
  else
    insert into public.product_images (product_id, url, public_id) values (new.id, new.image_file_url, new.image_file_public_id);
  end if;
  return null;
end;
$$;

create trigger products_image_to_gallery
  after insert or update of image_file_url, image_file_public_id on public.products
  for each row execute function public.products_image_to_gallery();

-- The product.update rule of lib/admin-permissions.ts: an active super admin, admin or stock manager,
-- or a staff account with the Products section.
create function public.admin_can_edit_products(p_admin_id bigint) returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from public.admin_users a
     where a.id = p_admin_id
       and a.active
       and (a.role in ('super_admin', 'admin', 'stock_manager')
            or (a.role = 'staff' and 'products' = any (coalesce(a.permissions, '{}'::text[]))))
  );
$$;

create function public.product_image_check(p_admin_id bigint, p_product_id bigint) returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.admin_can_edit_products(p_admin_id) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.products where id = p_product_id and deleted_at is null) then
    raise exception 'product not found' using errcode = 'no_data_found';
  end if;
end;
$$;

-- An uploaded image added after the others (the cover when it is the first). Returns its id.
create function public.product_image_add(p_admin_id bigint, p_product_id bigint, p_url text, p_public_id text) returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
  v_legacy text;
begin
  perform public.product_image_check(p_admin_id, p_product_id);
  -- One change to a product's pictures at a time (uploads run side by side).
  perform 1 from public.products where id = p_product_id for update;
  -- The cover check waits for the end of this change, whatever the session's setting (it runs below).
  set constraints public.product_images_settle deferred;
  -- A product whose only picture is the old Rails path keeps it, as its first image.
  if not exists (select 1 from public.product_images where product_id = p_product_id) then
    select image into v_legacy from public.products where id = p_product_id and image_file_url is null;
    if v_legacy is not null and v_legacy <> '' then
      insert into public.product_images (product_id, url, public_id) values (p_product_id, v_legacy, null);
    end if;
  end if;
  insert into public.product_images (product_id, url, public_id) values (p_product_id, p_url, p_public_id) returning id into v_id;
  set constraints public.product_images_settle immediate;
  return v_id;
end;
$$;

create function public.product_image_set_cover(p_admin_id bigint, p_product_id bigint, p_image_id bigint) returns void
language plpgsql
set search_path = ''
as $$
begin
  perform public.product_image_check(p_admin_id, p_product_id);
  -- One change to a product's pictures at a time (uploads run side by side).
  perform 1 from public.products where id = p_product_id for update;
  -- The cover check waits for the end of this change, whatever the session's setting (it runs below).
  set constraints public.product_images_settle deferred;
  if not exists (select 1 from public.product_images where id = p_image_id and product_id = p_product_id) then
    raise exception 'image not found' using errcode = 'no_data_found';
  end if;
  update public.product_images set is_cover = false where product_id = p_product_id and is_cover and id <> p_image_id;
  update public.product_images set is_cover = true where id = p_image_id and not is_cover;
  set constraints public.product_images_settle immediate;
end;
$$;

-- Removes an image (the next one becomes the cover when it was the cover). Returns its public_id, for
-- the Cloudinary delete.
create function public.product_image_delete(p_admin_id bigint, p_product_id bigint, p_image_id bigint) returns text
language plpgsql
set search_path = ''
as $$
declare
  v_public_id text;
begin
  perform public.product_image_check(p_admin_id, p_product_id);
  -- One change to a product's pictures at a time (uploads run side by side).
  perform 1 from public.products where id = p_product_id for update;
  -- The cover check waits for the end of this change, whatever the session's setting (it runs below).
  set constraints public.product_images_settle deferred;
  delete from public.product_images
   where id = p_image_id and product_id = p_product_id
  returning public_id into v_public_id;
  if not found then
    raise exception 'image not found' using errcode = 'no_data_found';
  end if;
  set constraints public.product_images_settle immediate;
  return v_public_id;
end;
$$;

-- Every product with a Cloudinary picture and no images yet gets it as image 1 and cover. Returns how
-- many were added (run once below; safe to run again).
create function public.product_images_backfill() returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_added integer;
begin
  insert into public.product_images (product_id, url, public_id)
  select p.id, p.image_file_url, p.image_file_public_id
    from public.products p
   where p.image_file_url is not null
     and not exists (select 1 from public.product_images i where i.product_id = p.id)
   order by p.id;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;

revoke all on function
  public.product_images_before_insert(),
  public.product_images_settle(),
  public.products_image_to_gallery(),
  public.admin_can_edit_products(bigint),
  public.product_image_check(bigint, bigint),
  public.product_image_add(bigint, bigint, text, text),
  public.product_image_set_cover(bigint, bigint, bigint),
  public.product_image_delete(bigint, bigint, bigint),
  public.product_images_backfill()
from public, anon, authenticated;

grant execute on function
  public.admin_can_edit_products(bigint),
  public.product_image_check(bigint, bigint),
  public.product_image_add(bigint, bigint, text, text),
  public.product_image_set_cover(bigint, bigint, bigint),
  public.product_image_delete(bigint, bigint, bigint),
  public.product_images_backfill()
to service_role;

select public.product_images_backfill();
