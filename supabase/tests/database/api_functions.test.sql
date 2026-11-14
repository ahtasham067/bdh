-- The pricing view and the functions that apply the Rails controllers' multi-row writes.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into public.categories (id, name) values (9001, 'pgtap category');
insert into public.products (id, category_id, name, selling_price, purchasing_price, discounted_price, stock, track_stock_quantity) values
  (9001, 9001, 'pgtap discounted', 150, 100, 120, 5, true),
  (9002, 9001, 'pgtap zero discount', 50, 20, 0, 0, true),
  (9003, 9001, 'pgtap sized', 999, 1, null, 0, true),
  (9004, 9001, 'pgtap below cost', 20, 25, null, 0, false);
insert into public.users (id, email, name) values (9001, 'pgtap@example.com', 'Pg Tap');

-- Pricing (Product#effective_price and friends)
select results_eq(
  $$ select effective_price, has_discount, discount_percentage, savings_amount, in_stock from public.products_api where id = 9001 $$,
  $$ values (120.00::numeric, true, 20.0::numeric, 30.00::numeric, true) $$,
  'a discounted price below the selling price is a discount'
);
select results_eq(
  $$ select effective_price, has_discount, discount_percentage, in_stock from public.products_api where id = 9002 $$,
  $$ values (50.00::numeric, false, null::numeric, false) $$,
  'a discounted price of 0 is no discount (it used to sell the product for 0)'
);
select is((select in_stock from public.products_api where id = 9004), true, 'untracked stock is always in stock');

-- Sizes
create temporary table pgtap_ids (name text primary key, id bigint) on commit drop;
insert into pgtap_ids values ('small', public.create_product_size(9003,
  '{"size_name":"Small","size_code":"S","price":"10","selling_price":"10","stock":2,"status":"active","position":1}'));
select results_eq(
  $$ select has_sizes, default_size_id from public.products where id = 9003 $$,
  $$ select true, id::integer from pgtap_ids where name = 'small' $$,
  'the first active size flags the product and becomes its default'
);
insert into pgtap_ids values ('large', public.create_product_size(9003,
  '{"size_name":"Large","size_code":"L","price":"30","selling_price":"30","stock":0,"status":"active","position":2}'));
select results_eq(
  $$ select default_size_id from public.products where id = 9003 $$,
  $$ select id::integer from pgtap_ids where name = 'small' $$,
  'a second active size keeps the default'
);
select results_eq(
  $$ select effective_price, sizes_active, min_price, max_price, in_stock from public.products_api where id = 9003 $$,
  $$ values (10.00::numeric, true, 10.00::numeric, 30.00::numeric, true) $$,
  'the default size drives the price; active sizes give the range and stock'
);
select is(
  public.delete_product_size(9003, (select id from pgtap_ids where name = 'small')),
  'blocked',
  'the default size cannot be deleted while other sizes are active'
);
select is(public.delete_product_size(9003, (select id from pgtap_ids where name = 'large')), 'deleted', 'a non-default size is deleted');
select is(public.delete_product_size(9003, (select id from pgtap_ids where name = 'small')), 'deleted', 'the last active size is deleted');
select results_eq(
  $$ select has_sizes, default_size_id from public.products where id = 9003 $$,
  $$ values (false, null::integer) $$,
  'without active sizes the product loses its flag and default'
);
insert into pgtap_ids values ('only', public.create_product_size(9003,
  '{"size_name":"Only","size_code":"O","price":"5","stock":1,"status":"active","position":0}'));
insert into pgtap_ids values ('hidden', public.create_product_size(9003,
  '{"size_name":"Hidden","size_code":"H","price":"5","stock":1,"status":"inactive","position":1}'));
select results_eq(
  $$ select default_size_id from public.products where id = 9003 $$,
  $$ select id::integer from pgtap_ids where name = 'hidden' $$,
  'Rails quirk kept: an inactive size added next to exactly one active size becomes the default'
);

select throws_ok(
  format('select public.reorder_product_sizes(9001, %L::jsonb)', jsonb_build_object((select id from pgtap_ids where name = 'only')::text, 3)),
  'P0002',
  null,
  'reordering a size of another product fails'
);
do $$ begin
  perform public.reorder_product_sizes(9003, jsonb_build_object((select id from pgtap_ids where name = 'only')::text, 7));
end $$;
select is((select position from public.product_sizes where id = (select id from pgtap_ids where name = 'only')), 7, 'reorder sets positions');

-- Orders
insert into pgtap_ids select 'order', (public.create_order(
  9001,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"320","delivery_charges":"89","total":"409"}',
  '[{"product_id":9001,"name":"Discounted","price":"120","image":null,"quantity":2},{"product_id":999999,"name":"Gone","price":"80","image":"x.jpg","quantity":1}]',
  '{"name":"Pg Tap","email":"pgtap@example.com","phone":"0300","address":"Street 1","city":null,"zip_code":null}'
) ->> 'order_id')::bigint;
select results_eq(
  $$ select count(*)::int from public.order_items where order_id = (select id from pgtap_ids where name = 'order') $$,
  $$ values (2) $$,
  'order items are stored'
);
select results_eq(
  $$ select product_id, quantity, amount, revenue_date = (now() at time zone 'utc')::date
     from public.revenues where order_id = (select id from pgtap_ids where name = 'order') order by id $$,
  $$ values (9001, 2, 40.00::numeric, true), (999999, 1, 80.00::numeric, true) $$,
  'revenue is the price paid less the cost (none known for a deleted product), dated in UTC'
);
select is(
  (select count(*)::int from public.shipping_addresses where order_id = (select id from pgtap_ids where name = 'order')),
  1,
  'the address is stored'
);
select is(
  (select status from public.orders where id = (select id from pgtap_ids where name = 'order')),
  'pending',
  'new orders are pending'
);

create temporary table pgtap_result (result jsonb) on commit drop;
insert into pgtap_result select public.create_order(
  9001,
  '{"status":"pending","payment_method":"cod","delivery_slot":"x","subtotal":"160","delivery_charges":"0","total":"160"}',
  '[{"product_id":9001,"name":"Discounted","price":"120","image":null,"quantity":1},{"product_id":9004,"name":"Below cost","price":"20","image":null,"quantity":2}]',
  null
);
select is((select result ? 'revenue_failed' from pgtap_result), false, 'a product sold below cost no longer fails the order (D-14, F-8)');
select results_eq(
  $$ select product_id, amount from public.revenues where order_id = (select (result ->> 'order_id')::bigint from pgtap_result) order by id $$,
  $$ values (9001, 20.00::numeric), (9004, -10.00::numeric) $$,
  'its loss is recorded with the other revenue rows'
);
select is(
  (select count(*)::int from public.shipping_addresses where order_id = (select (result ->> 'order_id')::bigint from pgtap_result)),
  0,
  'no address is stored when none (or an invalid one) was given'
);

-- Monthly revenue report
select results_eq(
  $$ select total_revenue from public.revenue_by_month(date_trunc('month', now() at time zone 'utc')::date, null)
     where month = to_char(now() at time zone 'utc', 'YYYY-MM') $$,
  $$ select sum(amount) from public.revenues
     where revenue_date >= date_trunc('month', now() at time zone 'utc')
       and revenue_date < date_trunc('month', now() at time zone 'utc') + interval '1 month' $$,
  'revenue is summed per month of revenue_date'
);
select is(
  (select count(*)::int from public.revenue_by_month('2000-01-01', '2000-01-31')),
  0,
  'the date range filters the report'
);

select * from finish();
rollback;
