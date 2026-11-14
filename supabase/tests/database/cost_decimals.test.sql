-- The cost per piece keeps two decimal places (products and sizes are numeric(10, 2)), and the revenue
-- create_order records from it is exact: (price - cost) x pieces, in numeric arithmetic.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into public.categories (id, name) values (9501, 'pgtap cost');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock, track_stock_quantity) values
  (9501, 9501, 'pgtap eraser', 10, 4.66, 0, false),
  (9502, 9501, 'pgtap pad', 100, 99.99, 0, false);
insert into public.product_sizes (id, product_id, size_name, size_code, price, selling_price, purchasing_price, stock) values
  (9501, 9502, 'A5', 'A5', 120, 120, 12.50, 0);
update public.products set has_sizes = true, default_size_id = 9501 where id = 9502;
insert into public.users (id, email, name) values (9501, 'pgtap-cost@example.com', 'Pg Cost');

select results_eq(
  $$ select purchasing_price from public.products where id in (9501, 9502) order by id $$,
  $$ values (4.66::numeric(10,2)), (99.99::numeric(10,2)) $$,
  'costs keep their two decimal places'
);
select is((select purchasing_price from public.product_sizes where id = 9501), 12.50::numeric(10,2), 'a size cost too');

create temporary table pgtap_order as
select (public.create_order(
  9501,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"150","delivery_charges":"0","total":"150"}',
  '[{"product_id":9501,"name":"pgtap eraser","price":"10","image":null,"quantity":3},
    {"product_id":9502,"product_size_id":9501,"name":"pgtap pad (A5)","price":"120","image":null,"quantity":1,"size_name":"A5"}]',
  null
) ->> 'order_id')::bigint as id;

select results_eq(
  $$ select product_id, amount from public.revenues where order_id = (select id from pgtap_order) order by id $$,
  $$ values (9501, 16.02::numeric(12,2)), (9502, 107.50::numeric(12,2)) $$,
  'revenue is (10 - 4.66) x 3 = 16.02 and (120 - 12.50) x 1 = 107.50, exactly'
);
select is(
  (select stock from public.products where id = 9501), 0,
  'a product that does not track stock is sold at 0 in stock, and its stock is left alone'
);

select * from finish();
rollback;
