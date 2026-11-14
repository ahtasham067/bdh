-- The product import's pictures and the category import (20261018000001_import_pictures_categories).
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into public.categories (id, name, description) values
  (9401, 'pgtap pictures', 'old text'),
  (9402, 'pgtap other', null);
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock, image_file_url, image_file_public_id) values
  (9401, 9401, 'pgtap pictured', 20, 10, 5, 'https://res.cloudinary.com/x/image/upload/v1/old.jpg', 'shop/old'),
  (9402, 9401, 'pgtap kept', 30, 10, 5, 'https://res.cloudinary.com/x/image/upload/v1/kept.jpg', 'shop/kept');

-- Products: an entry with `image` sets the picture; one without leaves it as it is.
select lives_ok(
  $$ select public.apply_product_import('[
       {"id": 9401, "attrs": {"name": "pgtap pictured", "category_id": 9401, "status": "published", "featured": false,
        "track_stock_quantity": true, "colors": [], "purchasing_price": 10, "selling_price": 20, "stock": 5,
        "sell_single": true, "sell_pack": false},
        "image": {"url": "https://res.cloudinary.com/x/image/upload/v1/new.jpg", "public_id": "shop/new"}},
       {"id": 9402, "attrs": {"name": "pgtap kept", "category_id": 9401, "status": "published", "featured": false,
        "track_stock_quantity": true, "colors": [], "purchasing_price": 10, "selling_price": 31, "stock": 5,
        "sell_single": true, "sell_pack": false}},
       {"id": null, "attrs": {"name": "pgtap new pictured", "slug": "pgtap-new-pictured", "category_id": 9401, "status": "published",
        "featured": false, "track_stock_quantity": true, "colors": [], "purchasing_price": 1, "selling_price": 2, "stock": 1,
        "sell_single": true, "sell_pack": false},
        "image": {"url": "https://res.cloudinary.com/x/image/upload/v1/added.jpg", "public_id": "shop/added"}}
     ]'::jsonb) $$,
  'an import with pictures applies'
);
select is(
  (select image_file_url || ' ' || image_file_public_id from public.products where id = 9401),
  'https://res.cloudinary.com/x/image/upload/v1/new.jpg shop/new',
  'an entry with a picture replaces it'
);
select is(
  (select image_file_url || ' ' || image_file_public_id || ' ' || selling_price from public.products where id = 9402),
  'https://res.cloudinary.com/x/image/upload/v1/kept.jpg shop/kept 31.00',
  'an entry without one keeps it (its other changes apply)'
);
select is(
  (select image_file_public_id from public.products where name = 'pgtap new pictured'),
  'shop/added',
  'a new product gets its picture'
);

-- Categories: added and updated together, or not at all; nothing is deleted.
select is(
  public.apply_category_import('[
    {"id": 9401, "name": "pgtap pictures renamed", "description": "new text"},
    {"id": null, "name": "pgtap added", "description": null}
  ]'::jsonb),
  '{"created": 1, "updated": 1}'::jsonb,
  'a category import counts what it added and updated'
);
select is((select name || ' / ' || description from public.categories where id = 9401), 'pgtap pictures renamed / new text', 'a category is renamed');
select is((select count(*)::integer from public.products where category_id = 9401), 3, 'and keeps its products');
select is((select count(*)::integer from public.categories where name = 'pgtap added' and deleted_at is null), 1, 'a category is added');
select is((select name from public.categories where id = 9402), 'pgtap other', 'categories not in the import are left alone');

select throws_ok(
  $$ select public.apply_category_import('[
       {"id": 9402, "name": "pgtap other renamed", "description": null},
       {"id": null, "name": "pgtap added", "description": null}
     ]'::jsonb) $$,
  '23505', null,
  'a name a live category already has fails the whole import'
);
select is((select name from public.categories where id = 9402), 'pgtap other', 'and changes nothing');

update public.categories set deleted_at = now() where id = 9402;
select throws_ok(
  $$ select public.apply_category_import('[{"id": 9402, "name": "pgtap ghost", "description": null}]'::jsonb) $$,
  'P0002', null,
  'an archived category is not updated'
);

select * from finish();
rollback;
