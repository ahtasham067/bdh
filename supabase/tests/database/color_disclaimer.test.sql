-- The per-product color disclaimer (20261012000001_color_disclaimer): off unless the admin turns it
-- on, and carried by the pricing view the storefront reads.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select has_column('public', 'products', 'color_disclaimer', 'products have color_disclaimer');
select col_not_null('public', 'products', 'color_disclaimer', 'color_disclaimer is never null');
select col_default_is('public', 'products', 'color_disclaimer', 'false', 'a new product shows no color disclaimer');

insert into public.categories (id, name) values (9701, 'pgtap disclaimer');
insert into public.products (id, category_id, name, selling_price, purchasing_price, colors) values
  (9701, 9701, 'pgtap chart paper', 20, 10, '[{"name": "Pink", "hex": "#F48FB1"}, {"name": "Blue", "hex": "#1565C0"}]');

select is((select color_disclaimer from public.products_api where id = 9701), false,
  'the pricing view carries it, off by default even with colors');

update public.products set color_disclaimer = true where id = 9701;
select is((select color_disclaimer from public.products_api where id = 9701), true, 'turned on, the view says so');

select * from finish();
rollback;
