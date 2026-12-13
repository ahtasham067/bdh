-- Push notifications (20261204000001_push_notifications, milestone M0d): the devices, their guest-order
-- subscriptions and the record of pushes sent are server-only; a token is one device row; an order's
-- event goes to a device once; a device's removal takes its subscriptions and messages; closing an
-- account removes its devices.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

-- Server-only: row level security on, and nothing granted to the browser roles.
select has_table('public', 'push_devices', 'push_devices exists');
select has_table('public', 'push_order_subscriptions', 'push_order_subscriptions exists');
select has_table('public', 'push_messages', 'push_messages exists');
select ok((select relrowsecurity from pg_class where oid = 'public.push_devices'::regclass), 'push_devices has row level security');
select ok((select relrowsecurity from pg_class where oid = 'public.push_order_subscriptions'::regclass), 'push_order_subscriptions has row level security');
select ok((select relrowsecurity from pg_class where oid = 'public.push_messages'::regclass), 'push_messages has row level security');
select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('push_devices', 'push_order_subscriptions', 'push_messages')
      and grantee in ('anon', 'authenticated')),
  0, 'anon and authenticated have no grants on the push tables'
);
select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('push_devices', 'push_order_subscriptions', 'push_messages')),
  0, 'and no policies'
);

-- A customer and their order, a guest order.
insert into public.users (id, email, name, phone_number, auth_email)
  values (9801, 'pgtap-push@example.com', 'Pg Push', '03009980001', 'pgtap-push@example.com');
insert into public.orders (id, user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, created_at, updated_at, guest_token_hash)
  values (9801, 9801, 'pending', 'cod', 'x', 500, 100, 600, now(), now(), null),
         (9802, null, 'pending', 'cod', 'x', 500, 100, 600, now(), now(), repeat('a', 64));

-- Devices: one row per token, a known token format and platform.
select lives_ok(
  $$ insert into public.push_devices (id, expo_token, platform, user_id, app_version)
       values (9801, 'ExponentPushToken[pgtap-customer-0001]', 'android', 9801, '1.0.0') $$,
  'a customer''s device registers'
);
select lives_ok(
  $$ insert into public.push_devices (id, expo_token, platform) values (9802, 'ExpoPushToken[pgtap-guest-0002]', 'ios') $$,
  'a device without a customer registers'
);
select throws_ok(
  $$ insert into public.push_devices (expo_token, platform) values ('ExponentPushToken[pgtap-customer-0001]', 'ios') $$,
  '23505', null, 'a token is one device row'
);
select throws_ok(
  $$ insert into public.push_devices (expo_token, platform) values ('not-a-push-token', 'ios') $$,
  '23514', null, 'something that isn''t an Expo push token is refused'
);
select throws_ok(
  $$ insert into public.push_devices (expo_token, platform) values ('ExponentPushToken[pgtap-web-0003]', 'web') $$,
  '23514', null, 'only ios and android'
);
select is((select enabled from public.push_devices where id = 9801), true, 'a device is enabled when registered');

-- Guest orders: a device follows each once.
select lives_ok(
  $$ insert into public.push_order_subscriptions (device_id, order_id) values (9802, 9802) $$,
  'a device follows a guest order'
);
select throws_ok(
  $$ insert into public.push_order_subscriptions (device_id, order_id) values (9802, 9802) $$,
  '23505', null, 'once'
);

-- Messages: one per order, device and event.
select lives_ok(
  $$ insert into public.push_messages (order_id, device_id, event) values (9801, 9801, 'placed') $$,
  'a push is claimed for an order''s event'
);
select is((select status from public.push_messages where order_id = 9801 and event = 'placed'), 'sending'::varchar, 'claimed as sending');
select throws_ok(
  $$ insert into public.push_messages (order_id, device_id, event) values (9801, 9801, 'placed') $$,
  '23505', null, 'the same event never goes to a device twice'
);
select lives_ok(
  $$ insert into public.push_messages (order_id, device_id, event) values (9801, 9801, 'confirmed') $$,
  'the next event goes'
);
select throws_ok(
  $$ insert into public.push_messages (order_id, device_id, event) values (9801, 9801, 'cancelled') $$,
  '23514', null, 'only the five order events'
);
select throws_ok(
  $$ update public.push_messages set status = 'lost' where order_id = 9801 and event = 'placed' $$,
  '23514', null, 'only the known statuses'
);
select lives_ok(
  $$ insert into public.push_messages (order_id, device_id, event) values (9802, 9802, 'placed') $$,
  'a guest order''s push'
);

-- A device removed (unsubscribed, or DeviceNotRegistered): its subscriptions and messages go with it.
delete from public.push_devices where id = 9802;
select is((select count(*)::int from public.push_order_subscriptions where device_id = 9802), 0, 'a removed device follows nothing');
select is((select count(*)::int from public.push_messages where device_id = 9802), 0, 'and its messages go');
select is((select count(*)::int from public.orders where id = 9802), 1, 'the order stays');

-- Closing the account (20261123000003, extended here) removes its devices.
select is(
  public.close_customer_account(9801, 'disabled-9801-0a1b2c3d4e5f@accounts.example.com') ->> 'closed',
  'true', 'the customer closes the account'
);
select is((select count(*)::int from public.push_devices where user_id = 9801 or id = 9801), 0, 'its push devices are removed');

select * from finish();
rollback;
