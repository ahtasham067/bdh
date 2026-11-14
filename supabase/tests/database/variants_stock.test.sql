-- Sizes as variants, pack pricing, stock that orders take, the product sync and import functions,
-- and the store settings (20260930000001_variants_stock_settings).
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into public.categories (id, name) values (9301, 'pgtap variants');
insert into public.users (id, email, name) values (9301, 'pgtap-variants@example.com', 'Pg Variants');
-- A product without sizes: 15 pieces, sold singly (20, no discount: 0) and in packs of 10 (180, 160 off).
insert into public.products (id, category_id, name, selling_price, discounted_price, purchasing_price, stock,
                             sell_pack, pack_size, pack_price, pack_discounted_price) values
  (9301, 9301, 'pgtap pens', 20, 0, 10, 15, true, 10, 180, 160),
  (9302, 9301, 'pgtap untracked', 5, null, 1, 0, false, null, null, null),
  (9303, 9301, 'pgtap sized', 100, null, 50, 0, false, null, null, null);
update public.products set track_stock_quantity = false where id = 9302;
insert into public.product_sizes (id, product_id, size_name, size_code, price, selling_price, discounted_price, purchasing_price,
                                  stock, sell_pack, pack_size, pack_price, pack_discounted_price, position, created_at, updated_at) values
  (9301, 9303, 'Small', 'S', 100, 100, 90, 50, 15, true, 10, 900, 0, 1, now(), now()),
  (9302, 9303, 'Medium', 'M', 120, 120, null, 60, 30, true, 12, 1300, 1200, 2, now(), now());
update public.products set has_sizes = true, default_size_id = 9301 where id = 9303;

-- Pricing
select results_eq(
  $$ select effective_price, has_discount, pack_effective_price, pack_has_discount, in_stock from public.products_api where id = 9301 $$,
  $$ values (20.00::numeric, false, 160.00::numeric, true, true) $$,
  'single and pack prices have their own discounts; 0 is no discount'
);
select results_eq(
  $$ select effective_price, pack_effective_price, pack_has_discount from public.product_sizes_api where id in (9301, 9302) order by id $$,
  $$ values (90.00::numeric, 900.00::numeric, false), (120.00::numeric, 1200.00::numeric, true) $$,
  'each size prices its single piece and its pack, a pack discount of 0 being none'
);

-- Stock: 15 pieces are one pack of 10 and 5 single pieces, not two packs.
select is(
  (public.create_order(9301, '{"status":"pending","payment_method":"cod","delivery_slot":"x","subtotal":"320","delivery_charges":"0","total":"320"}',
    '[{"product_id":9301,"name":"pgtap pens (Pack of 10)","price":"160","quantity":2,"pack_size":10}]', null) -> 'stock_errors'),
  '[{"size_id": null, "available": 15, "product_id": 9301}]'::jsonb,
  'two packs of 10 need 20 pieces: refused with what is left, and nothing is written'
);
select is((select stock from public.products where id = 9301), 15, 'a refused order takes no stock');
select ok(
  (public.create_order(9301, '{"status":"pending","payment_method":"cod","delivery_slot":"x","subtotal":"260","delivery_charges":"0","total":"260"}',
    '[{"product_id":9301,"name":"pgtap pens (Pack of 10)","price":"160","quantity":1,"pack_size":10},{"product_id":9301,"name":"pgtap pens","price":"20","quantity":5}]',
    null) ? 'order_id'),
  'one pack and five single pieces of the same 15 are sold together'
);
select is((select stock from public.products where id = 9301), 0, 'they took all 15 pieces');

-- Sizes: a Medium pack only takes Medium pieces; an untracked product is never limited.
select ok(
  (public.create_order(9301, '{"status":"pending","payment_method":"cod","delivery_slot":"x","subtotal":"1210","delivery_charges":"0","total":"1210"}',
    '[{"product_id":9303,"product_size_id":9302,"size_name":"Medium","color":"Blue","name":"pgtap sized (Medium, Pack of 12, Blue)","price":"1200","quantity":1,"pack_size":12},{"product_id":9302,"name":"pgtap untracked","price":"5","quantity":2}]',
    null) ? 'order_id'),
  'a sized pack and an untracked product'
);
select results_eq(
  $$ select id, stock from public.product_sizes where id in (9301, 9302) order by id $$,
  $$ values (9301::bigint, 15), (9302::bigint, 18) $$,
  'the Medium pack took 12 Medium pieces and left Small alone'
);
select is((select stock from public.products where id = 9302), 0, 'untracked stock is not taken');
select results_eq(
  $$ select product_size_id, size_name, pack_size, color from public.order_items where product_id = 9303 $$,
  $$ values (9302, 'Medium'::varchar, 12, 'Blue') $$,
  'the order item records the size, the pack and the color'
);

-- The admin form's size sync
select lives_ok(
  $$ select public.sync_product_sizes(9303, '[
       {"id": 9302, "size_name": "Medium", "size_code": "M", "status": "active", "stock": 40, "selling_price": "125", "discounted_price": "0",
        "sell_single": true, "sell_pack": false, "is_default": true},
       {"size_name": "Large", "size_code": "L", "status": "active", "stock": 8, "selling_price": "150",
        "sell_single": false, "sell_pack": true, "pack_size": 5, "pack_price": "700"}
     ]'::jsonb) $$,
  'sizes are updated, added and removed in one call'
);
select results_eq(
  $$ select size_name, stock, sell_single, sell_pack, position from public.product_sizes where product_id = 9303 order by position $$,
  $$ values ('Medium'::varchar, 40, true, false, 1), ('Large'::varchar, 8, false, true, 2) $$,
  'Small (left out) is gone, Medium updated, Large added'
);
select is((select default_size_id from public.products where id = 9303), 9302, 'the size marked default is the default');
select is(
  (select product_size_id from public.order_items where product_id = 9303),
  9302,
  'order items of kept sizes stay linked'
);

-- Import: all or nothing
select throws_ok(
  $$ select public.apply_product_import('[
       {"id": 9301, "attrs": {"name": "pgtap pens renamed", "category_id": 9301, "status": "published", "featured": false,
        "track_stock_quantity": true, "colors": [], "purchasing_price": 10, "selling_price": 25, "stock": 50,
        "sell_single": true, "sell_pack": false}},
       {"id": 999999, "attrs": {"name": "ghost", "category_id": 9301, "status": "published", "featured": false,
        "track_stock_quantity": true, "colors": [], "purchasing_price": 1, "selling_price": 1, "stock": 1,
        "sell_single": true, "sell_pack": false}}
     ]'::jsonb) $$,
  'P0002', null,
  'an import with a product that is gone fails as a whole'
);
select is((select name from public.products where id = 9301), 'pgtap pens', 'and changes nothing');

select * from finish();
rollback;
