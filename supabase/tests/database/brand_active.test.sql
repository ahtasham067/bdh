-- Inactive brands and the listing price (20261115000009_brand_active).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select has_column('public', 'brands', 'active', 'brands have an active flag');
select col_default_is('public', 'brands', 'active', 'true', 'brands start active');
select col_not_null('public', 'brands', 'active', 'and always say whether they are');

insert into public.brands (id, name, slug) values (910, 'Dollar', 'dollar');
update public.products set brand_id = 910 where id = 1;
select is((select brand_active from public.products_api where id = 1), true, 'products_api says the brand is on');
update public.brands set active = false where id = 910;
select is((select brand_active from public.products_api where id = 1), false, 'and off once switched off');
select is((select brand_name from public.products_api where id = 1), 'Dollar'::varchar, 'the brand is still named (the admin keeps it)');
select is((select brand_active from public.products_api where id = 2 and brand_id is null), null::boolean, 'a product without a brand has no flag');

-- The price a card shows: a product without sizes sold as single pieces lists its effective price.
select is(
  (select listing_price from public.products_api where id = 1),
  (select effective_price from public.products_api where id = 1),
  'a single-piece product lists its effective price'
);
-- The view stays the backend's only.
select ok(not has_table_privilege('anon', 'public.products_api', 'select'), 'anon cannot read products_api');

select * from finish();
rollback;
