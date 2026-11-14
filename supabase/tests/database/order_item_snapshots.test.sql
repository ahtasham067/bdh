-- Order item snapshots (20261002000001_order_item_snapshots): each item records its price before any
-- discount and the size's SKU, so the admin's order details don't depend on the product's current
-- state. A caller that doesn't send them (the code before this migration) stores nulls.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select has_column('public', 'order_items', 'original_price', 'order items have a price before discount');
select has_column('public', 'order_items', 'sku', 'order items have a SKU');

insert into public.categories (id, name) values (9301, 'pgtap snapshots');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values
  (9301, 9301, 'pgtap marker', 60, 20, 100);
insert into public.users (id, email, name) values (9301, 'pgtap-snapshots@example.com', 'Pg Snapshots');

create temporary table pgtap_order as
select (public.create_order(
  9301,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"110","delivery_charges":"89","total":"199"}',
  '[{"product_id":9301,"name":"pgtap marker (Blue)","price":"50","original_price":"60","sku":"MRK-B","image":null,"quantity":1,"color":"Blue"},
    {"product_id":9301,"name":"pgtap marker","price":"60","image":null,"quantity":1}]',
  null
) ->> 'order_id')::bigint as id;

select results_eq(
  $$ select original_price, sku from public.order_items where order_id = (select id from pgtap_order) order by id $$,
  $$ values (60.00::numeric(10,2), 'MRK-B'::text), (null::numeric(10,2), null::text) $$,
  'create_order stores the snapshots it is given, and nulls when a caller sends none'
);

select ok(
  not has_function_privilege('anon', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute'),
  'the browser roles still cannot place orders directly'
);
select ok(
  has_function_privilege('service_role', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute'),
  'the backend can'
);

select * from finish();
rollback;
