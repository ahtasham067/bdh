-- Brand logos (optional): the admin may upload one on Catalog → Brands, stored on Cloudinary like a
-- category's picture. The storefront's brand tiles show it, else the brand's initial.
--
-- Expand only: two nullable columns the code already live never reads.
-- Rollback (by hand, once no deployed code reads them):
--   alter table public.brands drop column image_public_id, drop column image_url;

alter table public.brands
  add column image_url text,
  add column image_public_id text,
  add constraint brands_image_url_length check (image_url is null or char_length(image_url) <= 2000),
  add constraint brands_image_public_id_length check (image_public_id is null or char_length(image_public_id) <= 500);
