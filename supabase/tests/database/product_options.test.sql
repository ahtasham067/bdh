-- Product colors and single piece / pack selling (20260928000001_product_options).
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into public.categories (id, name) values (9101, 'pgtap options');
insert into public.products (id, category_id, name, selling_price, purchasing_price) values
  (9101, 9101, 'pgtap plain', 20, 10);

select results_eq(
  $$ select colors, sell_single, sell_pack, pack_size, pack_price from public.products where id = 9101 $$,
  $$ values ('[]'::jsonb, true, false, null::integer, null::numeric) $$,
  'an existing product has no colors and is sold as single pieces only'
);

update public.products
set colors = '[{"name": "Red", "hex": "#D32F2F"}]', sell_pack = true, pack_size = 10, pack_price = 180
where id = 9101;

select results_eq(
  $$ select colors, sell_single, sell_pack, pack_size, pack_price, effective_price from public.products_api where id = 9101 $$,
  $$ values ('[{"name": "Red", "hex": "#D32F2F"}]'::jsonb, true, true, 10, 180.00::numeric, 20.00::numeric) $$,
  'the pricing view carries the options next to the single piece price'
);

select throws_ok(
  $$ update public.products set sell_single = false, sell_pack = false where id = 9101 $$,
  '23514', null,
  'a product is sold as single pieces, in packs, or both'
);

select throws_ok(
  $$ update public.products set pack_size = 1 where id = 9101 $$,
  '23514', null,
  'a pack holds at least two pieces'
);

select throws_ok(
  $$ update public.products set pack_price = null where id = 9101 $$,
  '23514', null,
  'a product sold in packs has a pack price'
);

select lives_ok(
  $$ update public.products set sell_pack = false, pack_size = null, pack_price = null, sell_single = true where id = 9101 $$,
  'turning packs off needs no pack size or price'
);

select throws_ok(
  $$ update public.products set colors = '{"name": "Red"}' where id = 9101 $$,
  '23514', null,
  'colors are a list'
);

select * from finish();
rollback;
