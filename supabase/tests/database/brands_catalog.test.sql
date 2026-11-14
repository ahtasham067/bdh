-- Brands and the catalog options added with them (20261115000002_brands_catalog_options).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- Only the backend reaches brands, like every table.
select is((select relrowsecurity from pg_class where oid = 'public.brands'::regclass), true, 'brands has row level security');
select ok(not has_table_privilege('anon', 'public.brands', 'select'), 'anon cannot read brands');
select ok(not has_table_privilege('authenticated', 'public.brands', 'select'), 'authenticated cannot read brands');
select ok(has_table_privilege('service_role', 'public.brands', 'insert'), 'the backend can add brands');

insert into public.brands (id, name, slug) values (900, 'Dollar', 'dollar');
select throws_ok($$ insert into public.brands (name, slug) values ('DOLLAR', 'dollar-2') $$, '23505', null, 'names are unique whatever their case');
select throws_ok($$ insert into public.brands (name, slug) values ('Other', 'dollar') $$, '23505', null, 'slugs are unique');
select throws_ok($$ insert into public.brands (name, slug) values ('   ', 'blank') $$, '23514', null, 'a name is not blank');

-- A product's brand, named by products_api; deleting the brand leaves the product without one.
update public.products set brand_id = 900 where id = 1;
select is((select brand_name from public.products_api where id = 1), 'Dollar'::varchar, 'products_api names the brand');
select is((select brand_slug from public.products_api where id = 1), 'dollar'::varchar, 'and its slug');
delete from public.brands where id = 900;
select is((select brand_id from public.products where id = 1), null::bigint, 'a deleted brand leaves its products without one');

-- The percentage discounts and the pack mode.
select throws_ok($$ update public.products set discount_percent = 100 where id = 1 $$, '23514', null, 'a percentage below 100');
select throws_ok($$ update public.product_sizes set pack_discount_percent = 0 where id = (select min(id) from public.product_sizes) $$, '23514', null, 'and above 0');
select throws_ok($$ update public.products set pack_mode = 'crate' where id = 1 $$, '23514', null, 'pack or bulk only');
select is((select pack_mode from public.products where id = 1), 'pack'::varchar, 'existing products sell packs as before');

select * from finish();
rollback;
