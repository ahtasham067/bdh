-- Product images (20261119000001_product_images): at most 5, exactly one cover, mirrored to products,
-- the old single-image writes, the backfill and the admin's right.
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- The cover check normally runs at the end of each transaction; here, after each statement.
set constraints all immediate;

select has_table('public', 'product_images', 'product images have a table');
select is((select relrowsecurity from pg_class where oid = 'public.product_images'::regclass), true, 'with row level security');

insert into public.categories (id, name) values (9501, 'pgtap images');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock, has_sizes) values
  (9501, 9501, 'pgtap five', 60, 20, 5, false),
  (9502, 9501, 'pgtap one', 60, 20, 5, false),
  (9503, 9501, 'pgtap old path', 60, 20, 5, false),
  (9504, 9501, 'pgtap rails path', 60, 20, 5, false);
update public.products set image = 'https://cdn.example.com/legacy/rails.jpg' where id = 9504;

insert into public.admin_users (id, username, email, role) values (9501, 'pgimgowner', 'pgimgowner@example.com', 'super_admin');
insert into public.admin_users (id, username, email, role, permissions) values
  (9502, 'pgimgorders', 'pgimgorders@example.com', 'staff', array['orders']),
  (9503, 'pgimgproducts', 'pgimgproducts@example.com', 'staff', array['products']);
insert into public.admin_users (id, username, email, role, active) values (9504, 'pgimgoff', 'pgimgoff@example.com', 'admin', false);

-- Five images: the first is the cover, in upload order, mirrored to the product.
insert into public.product_images (product_id, url, public_id)
select 9501, 'https://img.example/' || n || '.jpg', 'pg/' || n from generate_series(1, 5) n;
select is((select count(*) from public.product_images where product_id = 9501), 5::bigint, 'five images can be added');
select is((select url from public.product_images where product_id = 9501 and is_cover), 'https://img.example/1.jpg', 'the first one is the cover');
select is(
  (select array_agg(position order by id) from public.product_images where product_id = 9501),
  array[1, 2, 3, 4, 5],
  'they keep their upload order'
);
select is((select image_file_url from public.products where id = 9501), 'https://img.example/1.jpg', 'the product shows its cover');
select is((select image_file_public_id from public.products where id = 9501), 'pg/1', 'with its Cloudinary id');

select throws_ok(
  $$ insert into public.product_images (product_id, url) values (9501, 'https://img.example/6.jpg') $$,
  '23514', 'A product can have at most 5 images.', 'a sixth image is refused'
);
select throws_ok(
  $$ update public.product_images set is_cover = true where product_id = 9501 and position = 2 $$,
  '23505', null, 'two covers are refused'
);

-- Set cover, then delete the cover: the next image takes its place.
select lives_ok(
  $$ select public.product_image_set_cover(9501, 9501, (select id from public.product_images where product_id = 9501 and position = 3)) $$,
  'the owner sets another cover'
);
select is((select position from public.product_images where product_id = 9501 and is_cover), 3, 'the cover moved');
select is((select count(*) from public.product_images where product_id = 9501 and is_cover), 1::bigint, 'still exactly one cover');
select is((select image_file_url from public.products where id = 9501), 'https://img.example/3.jpg', 'the product shows the new cover');
select is(
  public.product_image_delete(9503, 9501, (select id from public.product_images where product_id = 9501 and is_cover)),
  'pg/3',
  'a Products sub-user deletes the cover, and gets its Cloudinary id back'
);
select is((select position from public.product_images where product_id = 9501 and is_cover), 1, 'the next image (the lowest left) becomes the cover');
select is((select image_file_url from public.products where id = 9501), 'https://img.example/1.jpg', 'and the product shows it');

-- One image: it is the cover; deleting it leaves the product without a picture.
select ok(public.product_image_add(9501, 9502, 'https://img.example/only.jpg', 'pg/only') is not null, 'an image added through the function');
select is((select is_cover from public.product_images where product_id = 9502), true, 'a single image is the cover');
select lives_ok($$ select public.product_image_delete(9501, 9502, (select id from public.product_images where product_id = 9502)) $$, 'the only image deleted');
select is((select image_file_url from public.products where id = 9502), null, 'the product has no picture again');

-- The old single-image writes (the form's product[image_file], the workbook import) keep the cover row in step.
update public.products set image_file_url = 'https://img.example/old.jpg', image_file_public_id = 'pg/old' where id = 9503;
select is((select url from public.product_images where product_id = 9503 and is_cover), 'https://img.example/old.jpg', 'a picture written to the product becomes its cover image');
update public.products set image_file_url = 'https://img.example/new.jpg', image_file_public_id = 'pg/new' where id = 9503;
select is(
  (select count(*) || ' ' || max(url) from public.product_images where product_id = 9503),
  '1 https://img.example/new.jpg',
  'a new one replaces the cover'
);
update public.products set image_file_url = null, image_file_public_id = null where id = 9503;
select is((select count(*) from public.product_images where product_id = 9503), 0::bigint, 'removing it removes the cover image');

-- The old Rails picture path becomes the first image when one is added.
select lives_ok($$ select public.product_image_add(9501, 9504, 'https://img.example/second.jpg', 'pg/second') $$, 'an image added beside a Rails picture');
select is(
  (select url from public.product_images where product_id = 9504 and is_cover),
  'https://cdn.example.com/legacy/rails.jpg',
  'the Rails picture is kept, as image 1 and cover'
);

-- An old product (written before this migration): the backfill gives it its picture as the cover.
set local session_replication_role = replica;
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock, has_sizes, image_file_url, image_file_public_id)
  values (9505, 9501, 'pgtap before migration', 60, 20, 5, false, 'https://img.example/before.jpg', 'pg/before');
set local session_replication_role = origin;
select is(public.product_images_backfill(), 1, 'the backfill adds the old product''s picture');
select is(
  (select url || ' ' || is_cover from public.product_images where product_id = 9505),
  'https://img.example/before.jpg true',
  'as its cover'
);

-- The right: the product.update rule, checked in the database too.
select throws_ok(
  $$ select public.product_image_add(9502, 9501, 'https://img.example/x.jpg', null) $$,
  '42501', 'forbidden', 'a sub-user without Products is refused'
);
select throws_ok(
  $$ select public.product_image_add(9504, 9501, 'https://img.example/x.jpg', null) $$,
  '42501', 'forbidden', 'a switched-off admin is refused'
);

-- The workbook import (bulk add) sets one picture the old way: it becomes the product's cover.
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock, has_sizes)
  values (9506, 9501, 'pgtap imported', 60, 20, 5, false);
select lives_ok(
  $$ select public.apply_product_import('[
       {"id": 9506, "attrs": {"name": "pgtap imported", "category_id": 9501, "status": "published", "featured": false,
        "track_stock_quantity": true, "colors": [], "purchasing_price": 20, "selling_price": 60, "stock": 5,
        "sell_single": true, "sell_pack": false},
        "image": {"url": "https://img.example/imported.jpg", "public_id": "pg/imported"}}
     ]'::jsonb) $$,
  'the workbook import sets a picture'
);
select is(
  (select url || ' ' || is_cover || ' ' || position from public.product_images where product_id = 9506),
  'https://img.example/imported.jpg true 1',
  'as the product''s first picture and cover'
);

-- Deleting a product takes its images with it.
delete from public.products where id = 9501;
select is((select count(*) from public.product_images where product_id = 9501), 0::bigint, 'a deleted product leaves no images');

select * from finish();
rollback;
