-- Product weights (20261125000001_product_weights): grams per piece and per pack on products and sizes,
-- carried by the pricing views, whether a way of selling has no weight, and the product form's and the
-- workbook's saves.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

select has_column('public', 'products', 'weight_grams', 'products have a weight per piece');
select has_column('public', 'products', 'pack_weight_grams', 'products have a pack weight');
select has_column('public', 'product_sizes', 'weight_grams', 'sizes have a weight per piece');
select has_column('public', 'product_sizes', 'pack_weight_grams', 'sizes have a pack weight');

insert into public.categories (id, name) values (9851, 'pgtap weights');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values
  (9851, 9851, 'pgtap single', 20, 10, 5),
  (9852, 9851, 'pgtap pack only', 200, 100, 50),
  (9853, 9851, 'pgtap bulk', 20, 10, 50),
  (9854, 9851, 'pgtap sized', 20, 10, 5);

select throws_ok($$update public.products set weight_grams = 0 where id = 9851$$, '23514', null, 'a weight of 0 g is refused');
select throws_ok($$update public.products set pack_weight_grams = 100001 where id = 9851$$, '23514', null, 'more than 100 kg is refused');

select has_column('public', 'products_api', 'weight_grams', 'the pricing view carries the weight');
select has_column('public', 'products_api', 'weight_missing', 'the pricing view says when a weight is missing');

select is((select weight_missing from public.products_api where id = 9851), true, 'single pieces without a weight: missing');
update public.products set weight_grams = 120 where id = 9851;
select is((select weight_missing from public.products_api where id = 9851), false, 'with a weight per piece: not missing');

-- Packs only: their own weight is enough.
update public.products set sell_single = false, sell_pack = true, pack_size = 10, pack_price = 180, pack_weight_grams = 1500
  where id = 9852;
select is((select weight_missing from public.products_api where id = 9852), false, 'a pack with its own weight: not missing');

-- Bulk counts pieces, so it needs the weight per piece whatever the pack weight.
update public.products set sell_pack = true, pack_mode = 'bulk', pack_size = 12, pack_price = 18, pack_weight_grams = 900
  where id = 9853;
update public.products set weight_grams = null where id = 9853;
select is((select weight_missing from public.products_api where id = 9853), true, 'bulk without a weight per piece: missing');

-- A product with sizes: each active size needs its weight.
select lives_ok(
  $$select public.sync_product_sizes(9854, '[
      {"size_name": "Small", "size_code": "S", "status": "active", "stock": 5, "selling_price": "20", "sell_single": true,
       "sell_pack": false, "is_default": true, "weight_grams": "80"},
      {"size_name": "Large", "size_code": "L", "status": "active", "stock": 5, "selling_price": "30", "sell_single": true,
       "sell_pack": false, "weight_grams": ""}
    ]'::jsonb)$$,
  'the product form saves the sizes with their weights'
);
select is(
  (select string_agg(size_code || '=' || coalesce(weight_grams::text, 'none'), ',' order by position) from public.product_sizes where product_id = 9854),
  'S=80,L=none',
  'a size keeps its weight, an empty one is none'
);
select is((select weight_missing from public.products_api where id = 9854), true, 'an active size without a weight: missing');
select is((select weight_grams from public.product_sizes_api where product_id = 9854 and size_code = 'S'), 80, 'the sizes view carries the weight');
update public.product_sizes set status = 'inactive' where product_id = 9854 and size_code = 'L';
select is((select weight_missing from public.products_api where id = 9854), false, 'only active sizes count');

-- The workbook: a weight only when the file has the column and the cell a value.
select lives_ok(
  $$select public.apply_product_import('[
      {"id": 9851, "attrs": {"name": "pgtap single", "category_id": 9851, "status": "published", "featured": false,
       "track_stock_quantity": true, "colors": [], "purchasing_price": 10, "selling_price": 20, "stock": 5,
       "sell_single": true, "sell_pack": false, "weight_grams": 250, "pack_weight_grams": null}},
      {"id": 9853, "attrs": {"name": "pgtap bulk", "category_id": 9851, "status": "published", "featured": false,
       "track_stock_quantity": true, "colors": [], "purchasing_price": 10, "selling_price": 20, "stock": 50,
       "sell_single": true, "sell_pack": true, "pack_size": 12, "pack_price": 18}}
    ]'::jsonb)$$,
  'an import with and without weights applies'
);
select is((select weight_grams from public.products where id = 9851), 250, 'an entry with a weight sets it');
select is((select pack_weight_grams from public.products where id = 9853), 900, 'an entry without the key keeps the stored weight');

select * from finish();
rollback;
