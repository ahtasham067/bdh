-- Permanently deleting an archived product (20261011000001_purge_archived_product): only a product in
-- Deleted items goes, with its sizes; orders keep their items and revenue, the items losing only the
-- link to the removed sizes. Only the backend may call it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into public.categories (id, name) values (9401, 'pgtap purge');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock, has_sizes, deleted_at) values
  (9401, 9401, 'pgtap archived sized', 60, 20, 0, true, now()),
  (9402, 9401, 'pgtap live', 60, 20, 5, false, null),
  (9403, 9401, 'pgtap archived plain', 30, 10, 5, false, now());
insert into public.product_sizes (id, product_id, size_name, size_code, price, selling_price, stock) values
  (9401, 9401, 'Small', 'S', 60, 60, 3),
  (9402, 9401, 'Large', 'L', 80, 80, 3);
update public.products set default_size_id = 9401 where id = 9401;
insert into public.users (id, email, name) values (9401, 'pgtap-purge@example.com', 'Pg Purge');
insert into public.orders (id, user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, created_at, updated_at)
  values (9401, 9401, 'delivered', 'cod', 'today-11:00-AM', 60, 0, 60, now(), now());
insert into public.order_items (id, order_id, product_id, product_size_id, name, price, image, quantity, size_name, created_at, updated_at)
  values (9401, 9401, 9401, 9401, 'pgtap archived sized (Small)', 60, 'https://img.example/sized.jpg', 1, 'Small', now(), now());
insert into public.revenues (order_id, product_id, quantity, amount, revenue_date, created_at, updated_at)
  values (9401, 9401, 1, 40, current_date, now(), now());

select is(public.purge_archived_product(9402), false, 'a live product is never deleted this way');
select ok(exists (select 1 from public.products where id = 9402), 'the live product is still there');

select is(public.purge_archived_product(9401), true, 'an archived product is deleted');
select ok(not exists (select 1 from public.products where id = 9401), 'the product is gone');
select ok(not exists (select 1 from public.product_sizes where product_id = 9401), 'its sizes are gone');
select results_eq(
  $$ select product_id, product_size_id, name::text, image::text, size_name::text from public.order_items where id = 9401 $$,
  $$ values (9401, null::integer, 'pgtap archived sized (Small)', 'https://img.example/sized.jpg', 'Small') $$,
  'the order keeps its item (name, image, size name), without the link to the removed size'
);
select is((select count(*)::integer from public.revenues where order_id = 9401), 1, 'the order keeps its revenue');
select is(public.purge_archived_product(9401), false, 'a deleted product cannot be deleted twice');
select ok(exists (select 1 from public.products where id = 9403), 'other archived products are untouched');

select ok(
  not has_function_privilege('anon', 'public.purge_archived_product(bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.purge_archived_product(bigint)', 'execute'),
  'the browser roles cannot delete products'
);
select ok(has_function_privilege('service_role', 'public.purge_archived_product(bigint)', 'execute'), 'the backend can');

select * from finish();
rollback;
