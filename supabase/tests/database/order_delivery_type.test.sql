-- Delivery or pickup on orders (20261125000003_order_delivery_type): what an order's delivery charge came
-- from, a pickup order's address without a street address, saved addresses' city, and the delivered-order
-- guard over the new columns.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

select has_column('public', 'orders', 'delivery_type', 'orders say delivery or pickup');
select has_column('public', 'orders', 'delivery_quote', 'orders keep the quote their charge came from');
select has_column('public', 'orders', 'delivery_charge_source', 'orders say whether staff set the charge');
select col_is_null('public', 'shipping_addresses', 'address', 'a pickup order has no street address');
select has_column('public', 'user_addresses', 'city', 'saved addresses have a city');

create temporary table pgtap_order (id bigint);
insert into pgtap_order select (public.create_order(
  null,
  '{"status": "pending", "payment_method": "cod", "delivery_slot": "Normal delivery (within 7 days)", "subtotal": "480.00",
    "delivery_charges": "320.16", "rounding_adjustment": "-0.16", "total": "800.00", "guest_token_hash": "pgtap-a",
    "delivery_type": "delivery", "delivery_service": "express", "delivery_weight_grams": "3000",
    "delivery_quote": {"version": 1, "city": "Sahiwal", "zone": "local", "chosen": "express"},
    "delivery_charge_calculated": "320.16", "delivery_charge_source": "calculated"}'::jsonb,
  '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 1}]'::jsonb,
  '{"name": "Guest", "phone": "03001234567", "address": "House 1, Farid Town", "city": "Sahiwal"}'::jsonb
) ->> 'order_id')::bigint;
select results_eq(
  $$select delivery_type, delivery_service, delivery_weight_grams, delivery_quote->>'zone', delivery_charge_calculated, delivery_charge_source
      from public.orders where id = (select id from pgtap_order)$$,
  $$values ('delivery'::varchar, 'express'::varchar, 3000, 'local', 320.16::numeric(10,2), 'calculated'::varchar)$$,
  'create_order stores the type, service, weight, quote, calculated charge and its source'
);

-- A pickup order: the address holds the contact details only.
insert into pgtap_order select (public.create_order(
  null,
  '{"status": "pending", "payment_method": "cod", "delivery_slot": "Pickup from shop", "subtotal": "50.00",
    "delivery_charges": "0.00", "total": "50.00", "guest_token_hash": "pgtap-b", "delivery_type": "pickup",
    "delivery_weight_grams": "500", "delivery_charge_calculated": "0", "delivery_charge_source": "calculated"}'::jsonb,
  '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 1}]'::jsonb,
  '{"name": "Guest", "phone": "03001234567", "email": null, "address": null, "city": null}'::jsonb
) ->> 'order_id')::bigint;
select results_eq(
  $$select o.delivery_type, a.address is null, a.name from public.orders o join public.shipping_addresses a on a.order_id = o.id
      where o.id = (select max(id) from pgtap_order)$$,
  $$values ('pickup'::varchar, true, 'Guest'::varchar)$$,
  'a pickup order keeps the name and phone without an address'
);

-- An order from before this release, or the code already live: nulls, as before.
insert into pgtap_order select (public.create_order(
  null,
  '{"status": "pending", "payment_method": "cod", "delivery_slot": "x", "subtotal": "50.00", "delivery_charges": "89.00", "total": "139.00",
    "guest_token_hash": "pgtap-c"}'::jsonb,
  '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 1}]'::jsonb,
  '{"name": "Guest", "phone": "03001234567", "address": "House 2"}'::jsonb
) ->> 'order_id')::bigint;
select results_eq(
  $$select delivery_type, delivery_quote, delivery_charge_source, delivery_charge_set_by from public.orders where id = (select max(id) from pgtap_order)$$,
  $$values (null::varchar, null::jsonb, null::varchar, null::bigint)$$,
  'an order without them stores nulls'
);

select throws_ok(
  $$update public.orders set delivery_type = 'drone' where id = (select min(id) from pgtap_order)$$,
  '23514', null, 'an order is delivered or picked up'
);
select throws_ok(
  $$update public.orders set delivery_charge_source = 'guess' where id = (select min(id) from pgtap_order)$$,
  '23514', null, 'a charge is calculated or set by staff'
);
select throws_ok(
  $$update public.orders set delivery_service = 'rocket' where id = (select min(id) from pgtap_order)$$,
  '23514', null, 'the service is one of the courier''s three'
);

-- Staff set a charge on a phone order: who set it is recorded with it.
insert into public.admin_users (id, username, email, role, active) values (9871, 'pgtap_charge_admin', 'pgtap-charge@example.com', 'admin', true);
insert into pgtap_order select (public.create_order(
  1,
  '{"status": "approved", "payment_method": "cod", "delivery_slot": "11:00-AM", "subtotal": "50.00", "delivery_charges": "0.00", "total": "50.00",
    "delivery_type": "delivery", "delivery_charge_calculated": "160.08", "delivery_charge_source": "manual",
    "delivery_charge_set_by": "9871"}'::jsonb,
  '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 1}]'::jsonb,
  null
) ->> 'order_id')::bigint;
select results_eq(
  $$select delivery_charge_source, delivery_charge_set_by, delivery_charge_set_at is not null, delivery_charge_calculated
      from public.orders where id = (select max(id) from pgtap_order)$$,
  $$values ('manual'::varchar, 9871::bigint, true, 160.08::numeric(10,2))$$,
  'a charge staff set records who and when'
);

-- Delivered is final, for the new columns too.
update public.orders set status = 'delivered' where id = (select min(id) from pgtap_order);
select throws_ok(
  $$update public.orders set delivery_type = 'pickup' where id = (select min(id) from pgtap_order)$$,
  '55000', null, 'a delivered order keeps its delivery type'
);
select throws_ok(
  $$update public.orders set delivery_charge_source = 'manual' where id = (select min(id) from pgtap_order)$$,
  '55000', null, 'a delivered order keeps where its charge came from'
);

select * from finish();
rollback;
