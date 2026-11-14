-- City zones, urgent delivery, the order's option/zone/place and saved addresses (20261115000005).
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- Settings: zones need the circle and both charges; urgent delivery needs its charge.
select throws_ok(
  $$update public.store_settings set delivery_pricing = 'zones' where id = 1$$,
  '23514', null, 'city zones without the circle and charges are refused'
);
select lives_ok(
  $$update public.store_settings set delivery_pricing = 'zones', zone_center_latitude = 30.6682, zone_center_longitude = 73.1114,
      zone_radius_km = 8, within_city_charge = 150, outside_city_charge = 400 where id = 1$$,
  'city zones with the circle and both charges are saved'
);
select throws_ok(
  $$update public.store_settings set zone_radius_km = 0.1 where id = 1$$,
  '23514', null, 'a radius under 0.5 km is refused'
);
select throws_ok(
  $$update public.store_settings set urgent_enabled = true, urgent_charge = null where id = 1$$,
  '23514', null, 'urgent delivery without a charge is refused'
);
select lives_ok(
  $$update public.store_settings set urgent_enabled = true, urgent_charge = 300 where id = 1$$,
  'urgent delivery with its charge is saved'
);

-- create_order stores the option, the zone and the place.
select ok(
  public.create_order(
    null,
    '{"status": "pending", "payment_method": "cod", "delivery_slot": "Normal delivery (within 7 days)", "subtotal": "50.00",
      "delivery_charges": "400.00", "total": "450.00", "guest_token_hash": "abc", "delivery_option": "normal", "delivery_zone": "outside",
      "delivery_place": "Gulberg, Lahore, Pakistan", "delivery_latitude": "31.520400", "delivery_longitude": "74.358700"}'::jsonb,
    '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 1}]'::jsonb,
    '{"name": "Guest", "phone": "03001234567", "address": "House 1, Gulberg, Lahore"}'::jsonb
  ) ? 'order_id',
  'create_order takes a normal delivery outside the city'
);
select is(
  (select row(delivery_option, delivery_zone, delivery_place, delivery_distance_km)::text from public.orders order by id desc limit 1),
  '(normal,outside,"Gulberg, Lahore, Pakistan",)',
  'and stores the option, zone and place (no road km with zones)'
);
select throws_ok(
  $$update public.orders set delivery_option = 'express' where id = (select max(id) from public.orders)$$,
  '23514', null, 'an unknown option is refused'
);

-- Saved addresses: the backend only (RLS on, no grants to the browser's roles).
select ok((select relrowsecurity from pg_class where oid = 'public.user_addresses'::regclass), 'user_addresses has RLS on');
select ok(
  not has_table_privilege('anon', 'public.user_addresses', 'select') and not has_table_privilege('authenticated', 'public.user_addresses', 'select'),
  'the browser roles cannot read saved addresses'
);
select throws_ok(
  $$insert into public.user_addresses (user_id, label, address) values ((select min(id) from public.users), '', 'House 1')$$,
  '23514', null, 'an address needs a name'
);
select lives_ok(
  $$insert into public.user_addresses (user_id, label, address, place, latitude, longitude)
    values ((select min(id) from public.users), 'Home', 'House 1, Street 2, Farid Town', 'Farid Town, Sahiwal', 30.676610, 73.052442)$$,
  'a saved address with its place and pin'
);

select * from finish();
rollback;
