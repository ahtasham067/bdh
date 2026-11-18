-- Delivery by distance inside a radius (20261117000002): the base charge, and orders whose delivery
-- charge the shop sets afterwards.
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select has_column('public', 'store_settings', 'delivery_base_charge', 'settings have a base charge');
select throws_ok(
  $$update public.store_settings set delivery_base_charge = -1 where id = 1$$,
  '23514', null, 'a negative base charge is refused'
);
select is((select count(*)::int from public.store_settings where delivery_pricing = 'zones'), 0, 'no store is left on city zones');
select lives_ok(
  $$update public.store_settings set delivery_pricing = 'distance', store_latitude = 30.651159, store_longitude = 73.1114,
      delivery_rate_per_km = 25, delivery_max_km = 9, delivery_min_charge = null, delivery_base_charge = 50 where id = 1$$,
  'distance pricing needs no minimum charge'
);

select has_column('public', 'orders', 'delivery_charge_pending', 'orders can wait for their delivery charge');
select col_default_is('public', 'orders', 'delivery_charge_pending', 'false', 'orders have their charge by default');

create temporary table pgtap_order (id bigint);
insert into pgtap_order select (public.create_order(
  null,
  '{"status": "pending", "payment_method": "cod", "delivery_slot": "Normal delivery (within 7 days)", "subtotal": "50.00",
    "delivery_charges": "0.00", "total": "50.00", "guest_token_hash": "abc", "delivery_option": "normal",
    "delivery_latitude": "31.520400", "delivery_longitude": "74.358700", "delivery_distance_km": "158.70",
    "delivery_charge_pending": true, "delivery_distance_source": "straight"}'::jsonb,
  '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 1}]'::jsonb,
  '{"name": "Guest", "phone": "03001234567", "address": "House 1, Gulberg, Lahore"}'::jsonb
) ->> 'order_id')::bigint;
select results_eq(
  $$select delivery_charge_pending, delivery_distance_source from public.orders where id = (select id from pgtap_order)$$,
  $$values (true, 'straight'::varchar)$$,
  'create_order stores the pending charge and how the km were measured'
);

insert into pgtap_order select (public.create_order(
  null,
  '{"status": "pending", "payment_method": "cod", "delivery_slot": "x", "subtotal": "50.00", "delivery_charges": "89.00", "total": "139.00", "guest_token_hash": "def"}'::jsonb,
  '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 1}]'::jsonb,
  '{"name": "Guest", "phone": "03001234567", "address": "House 2"}'::jsonb
) ->> 'order_id')::bigint;
select results_eq(
  $$select delivery_charge_pending, delivery_distance_source from public.orders where id = (select max(id) from pgtap_order)$$,
  $$values (false, null::varchar)$$,
  'an order without them has its charge, as before'
);
select throws_ok(
  $$update public.orders set delivery_distance_source = 'guess' where id = (select max(id) from pgtap_order)$$,
  '23514', null, 'the distance is by road or a straight line'
);
select lives_ok(
  $$update public.orders set delivery_charge_pending = false, delivery_charge_set_at = now(), delivery_charges = 120.70
    where id = (select min(id) from pgtap_order)$$,
  'staff set the charge later'
);

select * from finish();
rollback;
