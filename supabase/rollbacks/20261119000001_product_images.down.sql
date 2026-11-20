-- Rollback of 20261119000001_product_images.sql, run by hand (psql or the SQL editor) only if the
-- feature must be taken out. products.image_file_url / image_file_public_id still hold each product's
-- cover, so the code from before the feature keeps working; the other (non-cover) images are lost, and
-- their Cloudinary files stay until removed by hand.
begin;

drop trigger if exists products_image_to_gallery on public.products;

drop function if exists public.product_images_backfill();
drop function if exists public.product_image_delete(bigint, bigint, bigint);
drop function if exists public.product_image_set_cover(bigint, bigint, bigint);
drop function if exists public.product_image_add(bigint, bigint, text, text);
drop function if exists public.product_image_check(bigint, bigint);
drop function if exists public.admin_can_edit_products(bigint);
drop function if exists public.products_image_to_gallery();

-- The table's own triggers go with it.
drop table if exists public.product_images;
drop function if exists public.product_images_settle();
drop function if exists public.product_images_before_insert();

commit;
