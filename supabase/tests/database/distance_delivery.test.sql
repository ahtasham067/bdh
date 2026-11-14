-- Delivery charge modes (20261007000001_distance_delivery, 20261008000001_delivery_modes): a fixed
-- charge or a rate per road km (with a minimum and a maximum distance) from the shop's location, flat
-- by default; and the delivery pin and distance on orders.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

select has_column('public', 'store_settings', 'delivery_pricing', 'settings say how delivery is priced');
select col_default_is('public', 'store_settings', 'delivery_pricing', 'flat', 'flat pricing by default');
select has_column('public', 'store_settings', 'delivery_bands', 'the bands stay while older code may read them');
select has_column('public', 'store_settings', 'fixed_delivery_charge', 'settings hold the fixed charge');
select has_column('public', 'store_settings', 'delivery_rate_per_km', 'settings hold the rate per km');
select has_column('public', 'orders', 'delivery_distance_km', 'orders record the delivery distance');

select is(
  (select concat_ws(' ', delivery_pricing, coalesce(fixed_delivery_charge::text, 'env'), coalesce(store_latitude::text, 'none'), coalesce(delivery_rate_per_km::text, 'none'))
   from public.store_settings where id = 1),
  'flat env none none',
  'the settings row starts flat at the standard charge, without a location or rate'
);

select throws_ok(
  $$ update public.store_settings set delivery_pricing = 'zones' where id = 1 $$,
  '23514', null, 'only flat or distance pricing'
);
select throws_ok(
  $$ update public.store_settings set store_latitude = 30.65 where id = 1 $$,
  '23514', null, 'a location needs both latitude and longitude'
);
select throws_ok(
  $$ update public.store_settings set store_latitude = 95, store_longitude = 73 where id = 1 $$,
  '23514', null, 'latitude stays within -90..90'
);
select throws_ok(
  $$ update public.store_settings set fixed_delivery_charge = -1 where id = 1 $$,
  '23514', null, 'the fixed charge is 0 or more'
);
select throws_ok(
  $$ update public.store_settings set delivery_max_km = 0 where id = 1 $$,
  '23514', null, 'the maximum distance is above 0'
);
select throws_ok(
  $$ update public.store_settings set delivery_pricing = 'distance', store_latitude = 30.651159, store_longitude = 73.111400 where id = 1 $$,
  '23514', null, 'distance pricing needs a rate, a minimum and a maximum'
);
select throws_ok(
  $$ update public.store_settings
     set delivery_pricing = 'distance', delivery_rate_per_km = 25, delivery_min_charge = 70, delivery_max_km = 9
     where id = 1 $$,
  '23514', null, 'distance pricing needs the shop location'
);
select lives_ok(
  $$ update public.store_settings
     set delivery_pricing = 'distance', store_latitude = 30.651159, store_longitude = 73.111400,
         delivery_bands = '[{"upToKm": 9, "charge": 200}]'
     where id = 1 $$,
  'a band-only setup (the previous code) is still accepted'
);
select lives_ok(
  $$ update public.store_settings
     set delivery_pricing = 'distance', store_latitude = 30.651159, store_longitude = 73.111400, delivery_bands = '[]',
         delivery_rate_per_km = 25, delivery_min_charge = 70, delivery_max_km = 9, fixed_delivery_charge = 120
     where id = 1 $$,
  'distance pricing with a location, rate, minimum and maximum'
);

insert into public.categories (id, name) values (9501, 'pgtap distance');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values
  (9501, 9501, 'pgtap distance pen', 50, 20, 100);
insert into public.users (id, email, name) values (9501, 'pgtap-distance@example.com', 'Pg Distance');

create temporary table pgtap_orders as
select 'pinned' as name, (public.create_order(
  9501,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"50","delivery_charges":"70","total":"120",
    "delivery_latitude":"30.660000","delivery_longitude":"73.111400","delivery_distance_km":"0.98"}',
  '[{"product_id":9501,"name":"pgtap distance pen","price":"50","image":null,"quantity":1}]',
  null
) ->> 'order_id')::bigint as id
union all
select 'plain', (public.create_order(
  9501,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"50","delivery_charges":"89","total":"139"}',
  '[{"product_id":9501,"name":"pgtap distance pen","price":"50","image":null,"quantity":1}]',
  null
) ->> 'order_id')::bigint;

select results_eq(
  $$ select o.delivery_latitude, o.delivery_longitude, o.delivery_distance_km
     from public.orders o join pgtap_orders t on t.id = o.id order by t.name $$,
  $$ values (30.660000::numeric(9,6), 73.111400::numeric(9,6), 0.98::numeric(6,2)), (null::numeric(9,6), null::numeric(9,6), null::numeric(6,2)) $$,
  'create_order stores the pin and distance it is given, and nulls otherwise'
);

select ok(
  not has_function_privilege('anon', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute')
    and has_function_privilege('service_role', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute'),
  'only the backend can place orders'
);

select * from finish();
rollback;
