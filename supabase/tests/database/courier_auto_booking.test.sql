-- Automatic courier booking (20261128000001_courier_auto_booking): the switch and Leopards' shipment type
-- names on store_settings, a shipment's attempts and retry time, the courier cities' flags, and who may
-- save the settings (lib/admin-permissions.ts `delivery.update`).
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

select is((select courier_auto_book from public.store_settings where id = 1), false, 'automatic booking starts switched off');
select is(
  (select courier_shipment_types from public.store_settings where id = 1),
  '{"express": "overnight", "economy": "", "overland": ""}'::jsonb,
  'Express starts as Leopards'' documented "overnight"; Economy and Overland start blank'
);

select throws_ok(
  $$update public.store_settings set courier_shipment_types = '{"express": "overnight", "economy": ""}' where id = 1$$,
  '23514', null, 'every service has its name (blank allowed)'
);
select throws_ok(
  $$update public.store_settings set courier_shipment_types = '{"express": "overnight", "economy": "", "overland": "", "rush": "x"}' where id = 1$$,
  '23514', null, 'no other keys'
);
select throws_ok(
  $$update public.store_settings set courier_shipment_types = '{"express": 1, "economy": "", "overland": ""}' where id = 1$$,
  '23514', null, 'names are text'
);
select throws_ok(
  $$update public.store_settings set courier_shipment_types = '{"express": "<script>", "economy": "", "overland": ""}' where id = 1$$,
  '23514', null, 'names are letters, digits, spaces, _ and - only'
);
select throws_ok(
  $$update public.store_settings set courier_shipment_types = '["overnight"]' where id = 1$$,
  '23514', null, 'an object, not a list'
);

-- Every writer of the settings row runs as service_role, which can run the check.
set local role service_role;
select lives_ok($$update public.store_settings set courier_shipment_types = courier_shipment_types where id = 1$$, 'service_role still saves the settings');
reset role;

-- Shipments: an automatic booking that needs attention may lack a courier city; an active one may not.
insert into public.orders (id, user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, created_at, updated_at)
  values (9211, (select min(id) from public.users), 'pending', 'cod', 'x', 500, 100, 600, now(), now());

select lives_ok(
  $$insert into public.shipments (order_id, provider, status, auto, cod_amount, weight_grams, pieces, error)
    values (9211, 'mock', 'failed', true, 600, 1000, 1, 'Choose the city from the courier''s list.')$$,
  'a failed automatic booking without a courier city is kept (needs attention)'
);
select is((select attempts from public.shipments where order_id = 9211), 1, 'a booking starts at its first attempt');
select throws_ok(
  $$update public.shipments set status = 'booking' where order_id = 9211$$,
  '23514', null, 'an active booking has its courier city'
);
select throws_ok(
  $$update public.shipments set attempts = 0 where order_id = 9211$$,
  '23514', null, 'attempts count from 1'
);
select throws_ok(
  $$update public.shipments set service = 'rush' where order_id = 9211$$,
  '23514', null, 'the service is one of ours'
);
select lives_ok(
  $$update public.shipments set status = 'booking', attempts = 2, destination_city_id = '1', destination_city_name = 'Sahiwal', service = 'express', shipment_type = 'overnight'
     where order_id = 9211 and status = 'failed'$$,
  'a retry reuses the row'
);
select throws_ok(
  $$insert into public.shipments (order_id, provider, status, cod_amount, weight_grams, pieces, destination_city_id, destination_city_name)
    values (9211, 'mock', 'booking', 600, 1000, 1, '1', 'Sahiwal')$$,
  '23505', null, 'still one active shipment per order: no double booking'
);

-- The courier's city flags.
select lives_ok(
  $$insert into public.courier_cities (provider, city_id, name, allow_as_origin, allow_as_destination, shipment_types)
    values ('mock', 'pgtap-1', 'Pgtap City', true, false, '["overnight", "detain"]')$$,
  'a courier city keeps its flags and shipment types'
);
select throws_ok(
  $$update public.courier_cities set shipment_types = '"overnight"' where city_id = 'pgtap-1'$$,
  '23514', null, 'shipment types are a list'
);

-- Who may save the settings: an active super admin or admin, or a staff account with the Delivery section.
insert into public.admin_users (id, username, email, role, active, permissions) values
  (9871, 'pgtap_auto_stock', 'pgtap-auto-stock@example.com', 'stock_manager', true, null),
  (9872, 'pgtap_auto_staff', 'pgtap-auto-staff@example.com', 'staff', true, array['delivery']),
  (9873, 'pgtap_auto_orders', 'pgtap-auto-orders@example.com', 'staff', true, array['orders']);

select throws_ok(
  $$select public.save_courier_booking_settings(9871, true, '{"express": "overnight", "economy": "", "overland": ""}')$$,
  '42501', null, 'a stock manager may not switch automatic booking on'
);
select throws_ok(
  $$select public.save_courier_booking_settings(9873, true, '{"express": "overnight", "economy": "", "overland": ""}')$$,
  '42501', null, 'staff without the Delivery section may not'
);
select lives_ok(
  $$select public.save_courier_booking_settings(9872, true, '{"express": "overnight", "economy": "detain", "overland": "overland"}')$$,
  'staff with the Delivery section save them'
);
select is(
  (select courier_auto_book::text || ' ' || (courier_shipment_types->>'economy') from public.store_settings where id = 1),
  'true detain',
  'the switch and the names are saved together'
);
select ok(
  not has_function_privilege('authenticated', 'public.save_courier_booking_settings(bigint, boolean, jsonb)', 'execute'),
  'the browser can never call it'
);

select * from finish();
rollback;
