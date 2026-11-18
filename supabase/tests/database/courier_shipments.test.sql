-- Courier shipments (20261117000004_courier_shipments).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select has_table('public', 'shipments', 'shipments are stored');
select has_table('public', 'courier_cities', 'the courier cities are cached');
select is((select relrowsecurity from pg_class where oid = 'public.shipments'::regclass), true, 'shipments have RLS');
select ok(not has_table_privilege('anon', 'public.shipments', 'select'), 'the browser can never read shipments');

insert into public.orders (id, user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, created_at, updated_at)
  values (9201, (select min(id) from public.users), 'approved', 'cod', 'x', 500, 100, 600, now(), now());
insert into public.shipments (order_id, provider, status, cod_amount, weight_grams, pieces, destination_city_id, destination_city_name)
  values (9201, 'mock', 'booking', 600, 1000, 1, '1', 'Sahiwal');

select throws_ok(
  $$insert into public.shipments (order_id, provider, status, cod_amount, weight_grams, pieces, destination_city_id, destination_city_name)
    values (9201, 'mock', 'booking', 600, 1000, 1, '1', 'Sahiwal')$$,
  '23505', null, 'one active shipment per order: no double booking'
);
select throws_ok(
  $$update public.shipments set status = 'booked' where order_id = 9201$$,
  '23514', null, 'a booked shipment has its consignment number'
);
select lives_ok(
  $$update public.shipments set status = 'failed', error = 'Invalid city' where order_id = 9201$$,
  'a failed booking frees the order'
);
select lives_ok(
  $$insert into public.shipments (order_id, provider, status, cod_amount, weight_grams, pieces, destination_city_id, destination_city_name)
    values (9201, 'mock', 'booking', 600, 1000, 1, '1', 'Sahiwal')$$,
  'and it can be booked again'
);

select * from finish();
rollback;
