-- Percentage discounts (20261115000003_discount_percent, to the paisa since 20261115000007): the
-- discounted price follows the percentage.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

update public.products set selling_price = 50, discounted_price = null, discount_percent = null where id = 1;

update public.products set discount_percent = 10 where id = 1;
select is((select discounted_price from public.products where id = 1), 45.00::numeric(10,2), '10% off 50 is 45');

update public.products set selling_price = 55 where id = 1;
select is((select discounted_price from public.products where id = 1), 49.50::numeric(10,2), 'a new price moves it: 10% off 55 is 49.50, to the paisa');

-- Less than a rupee off is a discount too (it used to round back to the price).
update public.products set selling_price = 8 where id = 1;
select is((select discounted_price from public.products where id = 1), 7.20::numeric(10,2), '10% off 8 is 7.20');
update public.products set discount_percent = 5 where id = 1;
select is((select discounted_price from public.products where id = 1), 7.60::numeric(10,2), '5% off 8 is 7.60');
update public.products set selling_price = 7, discount_percent = 33.33 where id = 1;
select is((select discounted_price from public.products where id = 1), 4.67::numeric(10,2), '33.33% off 7 is 4.6669, 4.67 to the paisa');
update public.products set selling_price = 55, discount_percent = 10 where id = 1;

-- A fixed discounted price written with the percentage unchanged is kept (the form switching modes),
-- then clearing the percentage leaves it.
update public.products set discounted_price = 40 where id = 1;
select is((select discounted_price from public.products where id = 1), 40.00::numeric(10,2), 'an explicit discounted price is kept');
update public.products set discount_percent = null where id = 1;
select is((select discounted_price from public.products where id = 1), 40.00::numeric(10,2), 'and stays once the percentage is cleared');
update public.products set selling_price = 60 where id = 1;
select is((select discounted_price from public.products where id = 1), 40.00::numeric(10,2), 'without a percentage the price no longer moves it');

-- A new percentage wins over a stale price.
update public.products set discount_percent = 25 where id = 1;
select is((select discounted_price from public.products where id = 1), 45.00::numeric(10,2), '25% off 60 is 45');

-- Packs, on a size.
update public.product_sizes set sell_pack = true, pack_size = 10, pack_price = 1800, pack_discounted_price = null, pack_discount_percent = 12.5
where id = (select min(id) from public.product_sizes);
select is((select pack_discounted_price from public.product_sizes where id = (select min(id) from public.product_sizes)), 1575.00::numeric(10,2), '12.5% off a pack of 1800 is 1575');

-- A new size with a percentage gets its price at once.
insert into public.product_sizes (product_id, size_name, size_code, status, stock, price, selling_price, discount_percent, position, created_at, updated_at)
values (1, 'Percent size', 'PCT', 'active', 1, 200, 200, 15, 99, now(), now());
select is((select discounted_price from public.product_sizes where size_name = 'Percent size'), 170.00::numeric(10,2), '15% off 200 is 170 on insert');

select is((select discount_percentage from public.products_api where id = 1), 25.0, 'the API shows the discount as usual');

select * from finish();
rollback;
