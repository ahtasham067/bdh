-- Brand logos (20261116000002_brand_logos).
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select has_column('public', 'brands', 'image_url', 'brands have a logo address');
select has_column('public', 'brands', 'image_public_id', 'and its Cloudinary id');

insert into public.brands (id, name, slug) values (901, 'Logo Brand', 'logo-brand');
select is((select image_url from public.brands where id = 901), null, 'a brand needs no logo');
select throws_ok(
  $$ update public.brands set image_url = repeat('x', 2001) where id = 901 $$,
  '23514', null, 'a logo address is at most 2000 characters'
);

select * from finish();
rollback;
