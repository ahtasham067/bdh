-- Delivered is final (20261123000001_delivered_final): once an order is delivered its business columns
-- never change again, whoever writes them; the WhatsApp state, updated_at, the instructions and the
-- columns foreign keys set to null still may. Other orders move as before.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into public.categories (id, name) values (9701, 'pgtap delivered');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values (9701, 9701, 'pgtap ruler', 40, 20, 100);
insert into public.users (id, email, name) values (9701, 'pgtap-delivered@example.com', 'Pg Delivered');
insert into public.admin_users (id, username, email, role) values (9701, 'pgtap-charger', 'pgtap-charger@example.com', 'admin');

create temporary table pgtap_delivered as
select key, (public.create_order(
  9701,
  '{"status": "pending", "payment_method": "cod", "delivery_slot": "Normal delivery (within 7 days)", "subtotal": "40.00",
    "delivery_charges": "89.00", "total": "129.00", "delivery_option": "normal"}'::jsonb,
  '[{"product_id": 9701, "name": "pgtap ruler", "price": "40.00", "image": null, "quantity": 1}]'::jsonb,
  null
) ->> 'order_id')::bigint as id
from (values ('delivered'), ('pending'), ('spaced')) as keys(key);

-- Staff set the delivery charge of the order that will be delivered (the admin is deleted further down).
update public.orders set delivery_charge_set_by = 9701, delivery_charge_set_at = now() at time zone 'utc'
where id = (select id from pgtap_delivered where key = 'delivered');

select lives_ok(
  $$ update public.orders set status = 'delivered' where id = (select id from pgtap_delivered where key = 'delivered') $$,
  'an order moves to delivered'
);
select lives_ok(
  $$ update public.orders set status = ' Delivered ' where id = (select id from pgtap_delivered where key = 'spaced') $$,
  'also written with another case or spacing'
);

-- Every business column is refused, with the API's message.
select throws_ok(
  format($$ update public.orders set %s where id = (select id from pgtap_delivered where key = 'delivered') $$, change),
  '55000', 'This order is delivered, so it can''t be changed.', what
)
from (values
  ('status = ''pending''', 'its status can''t go back'),
  ('status = ''on-the-way''', 'nor move to another status'),
  ('payment_method = ''payfast_card''', 'nor its payment method'),
  ('delivery_slot = ''2026-12-01 11:00-12:00''', 'nor its delivery time'),
  ('subtotal = 41', 'nor its subtotal'),
  ('delivery_charges = 0', 'nor its delivery charge'),
  ('rounding_adjustment = 0.25', 'nor its rounding'),
  ('total = 1', 'nor its total'),
  ('delivery_charge_pending = true', 'nor whether its delivery charge is to be set'),
  ('delivery_option = ''urgent''', 'nor its delivery option'),
  ('delivery_latitude = 30.67, delivery_longitude = 73.11', 'nor its pin'),
  ('delivery_distance_km = 3.5', 'nor its road distance'),
  ('delivery_distance_source = ''road''', 'nor how the distance was measured')
) as changes(change, what);

select is(
  (select row(status, payment_method, delivery_slot, subtotal, delivery_charges, total)::text from public.orders
   where id = (select id from pgtap_delivered where key = 'delivered')),
  '(delivered,cod,"Normal delivery (within 7 days)",40.00,89.00,129.00)',
  'and nothing changed'
);

-- What stays writable.
select lives_ok(
  $$ update public.orders set whatsapp_status = 'sent', whatsapp_message_id = 'wamid.pgtap', whatsapp_attempts = 1,
       whatsapp_last_attempt_at = now() at time zone 'utc', whatsapp_delivery = 'read'
     where id = (select id from pgtap_delivered where key = 'delivered') $$,
  'its WhatsApp state still updates (delivery reports, resends)'
);
select lives_ok(
  $$ update public.orders set updated_at = (now() at time zone 'utc') + interval '1 minute' where id = (select id from pgtap_delivered where key = 'delivered') $$,
  'and updated_at'
);
select lives_ok(
  $$ update public.orders set instructions = 'Ring twice' where id = (select id from pgtap_delivered where key = 'delivered') $$,
  'and the instructions'
);
select lives_ok(
  $$ update public.orders set status = 'delivered', total = 129, subtotal = 40.0 where id = (select id from pgtap_delivered where key = 'delivered') $$,
  'writing the same values is no change'
);
select lives_ok($$ delete from public.admin_users where id = 9701 $$, 'deleting the admin who set its delivery charge still works');
select is(
  (select delivery_charge_set_by from public.orders where id = (select id from pgtap_delivered where key = 'delivered')),
  null::bigint,
  'and only clears who set it'
);

-- Written differently, still delivered.
select throws_ok(
  $$ update public.orders set total = 1 where id = (select id from pgtap_delivered where key = 'spaced') $$,
  '55000', 'This order is delivered, so it can''t be changed.', 'a status of '' Delivered '' is final too'
);

-- Other orders move as before.
select lives_ok(
  $$ update public.orders set status = 'approved', total = 130, delivery_slot = '2026-12-01 11:00-12:00'
     where id = (select id from pgtap_delivered where key = 'pending') $$,
  'an order not delivered changes as before'
);

select ok(
  not has_function_privilege('anon', 'public.orders_delivered_final()', 'execute')
  and not has_function_privilege('authenticated', 'public.orders_delivered_final()', 'execute'),
  'the browser roles cannot run the trigger function'
);

select * from finish();
rollback;
