-- Order tracking (20261202000001_courier_tracking): Leopards' booking answer on the shipment, and the
-- WhatsApp tracking message log (one per order and kind; server only). The rows are this test's own,
-- removed by the rollback at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

select has_column('public', 'shipments', 'booking_response', 'a shipment keeps Leopards'' booking answer');
select has_column('public', 'shipments', 'returned_alerted_at', 'and when the shop was told the parcel came back');
select has_table('public', 'whatsapp_messages', 'the WhatsApp message log exists');
select has_column('public', 'whatsapp_messages', 'tracking_number', 'with the tracking number each message gave');
select ok((select relrowsecurity from pg_class where oid = 'public.whatsapp_messages'::regclass), 'it has row level security');
select ok(not has_table_privilege('anon', 'public.whatsapp_messages', 'select'), 'anon reads nothing');
select ok(not has_table_privilege('authenticated', 'public.whatsapp_messages', 'select'), 'authenticated reads nothing');

set local role service_role;
select lives_ok($$insert into public.whatsapp_messages (order_id, kind, status) values (1, 'tracking', 'pending')$$, 'the server logs a tracking message');
select throws_ok($$insert into public.whatsapp_messages (order_id, kind) values (1, 'tracking')$$, '23505', null, 'one tracking message per order');
select throws_ok($$insert into public.whatsapp_messages (order_id, kind) values (1, 'promo')$$, '23514', null, 'only the kinds the shop sends');
select throws_ok($$update public.whatsapp_messages set status = 'lost' where order_id = 1$$, '23514', null, 'only Meta''s statuses');
select throws_ok($$insert into public.whatsapp_messages (order_id, kind) values (999999, 'tracking')$$, '23503', null, 'only for an order that exists');
reset role;

insert into public.shipments (order_id, provider, status, cod_amount, weight_grams, pieces, destination_city_id, destination_city_name)
values (1, 'mock', 'failed', 0, 500, 1, '1', 'Test City');
select throws_ok(
  $$update public.shipments set booking_response = '"just text"' where order_id = 1$$,
  '23514', null, 'the booking answer is Leopards'' JSON object (or list)'
);
select lives_ok($$update public.shipments set booking_response = '{"status": 1, "track_number": "LE1"}' where order_id = 1$$, 'an answer object is kept');

select * from finish();
rollback;
