-- The "rate changes frequently" flag (20261021000001_rate_changes_frequently): off unless the admin
-- marks it, carried by the pricing view, and set by the product import only when an entry gives it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select has_column('public', 'products', 'rate_changes_frequently', 'products have rate_changes_frequently');
select col_not_null('public', 'products', 'rate_changes_frequently', 'rate_changes_frequently is never null');
select col_default_is('public', 'products', 'rate_changes_frequently', 'false', 'a new product is not marked');

insert into public.categories (id, name) values (9801, 'pgtap rates');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values
  (9801, 9801, 'pgtap marked', 20, 10, 5),
  (9802, 9801, 'pgtap unmarked', 30, 10, 5);

select is((select rate_changes_frequently from public.products_api where id = 9801), false,
  'the pricing view carries it, off by default');
update public.products set rate_changes_frequently = true where id = 9801;
select is((select rate_changes_frequently from public.products_api where id = 9801), true, 'marked, the view says so');

-- An entry without the key keeps the flag; one with it sets or clears it; a new product starts unmarked.
select lives_ok(
  $$ select public.apply_product_import('[
       {"id": 9801, "attrs": {"name": "pgtap marked", "category_id": 9801, "status": "published", "featured": false,
        "track_stock_quantity": true, "colors": [], "purchasing_price": 10, "selling_price": 21, "stock": 5,
        "sell_single": true, "sell_pack": false}},
       {"id": 9802, "attrs": {"name": "pgtap unmarked", "category_id": 9801, "status": "published", "featured": false,
        "track_stock_quantity": true, "colors": [], "purchasing_price": 10, "selling_price": 30, "stock": 5,
        "sell_single": true, "sell_pack": false, "rate_changes_frequently": true}},
       {"id": null, "attrs": {"name": "pgtap new rate", "slug": "pgtap-new-rate", "category_id": 9801, "status": "published",
        "featured": false, "track_stock_quantity": true, "colors": [], "purchasing_price": 1, "selling_price": 2, "stock": 1,
        "sell_single": true, "sell_pack": false}}
     ]'::jsonb) $$,
  'an import with and without the flag applies'
);
select is(
  (select rate_changes_frequently::text || ' ' || selling_price from public.products where id = 9801),
  'true 21.00',
  'an entry without the key keeps the flag (its other changes apply)'
);
select is((select rate_changes_frequently from public.products where id = 9802), true, 'an entry with it sets the flag');
select is((select rate_changes_frequently from public.products where slug = 'pgtap-new-rate'), false, 'a new product starts unmarked');

select * from finish();
rollback;
