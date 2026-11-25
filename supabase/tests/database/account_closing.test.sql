-- Account closing (20261123000003_account_closing): close_customer_account disables a customer's account
-- and frees its email and phone in one statement; the name, saved addresses and orders stay. Only the
-- backend may call it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- Server-only.
select ok(
  not has_function_privilege('anon', 'public.close_customer_account(bigint, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.close_customer_account(bigint, text)', 'execute'),
  'the browser roles cannot close accounts'
);
select ok(has_function_privilege('service_role', 'public.close_customer_account(bigint, text)', 'execute'), 'the backend can');

-- A customer with a saved address and an order.
insert into public.users (id, email, name, phone_number, address, auth_email)
  values (9901, 'pgtap-closing@example.com', 'Pg Closing', '03009990001', '1 Closing Road', 'pgtap-closing@example.com');
insert into public.user_addresses (user_id, label, address) values (9901, 'Home', '1 Closing Road');
insert into public.orders (id, user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, created_at, updated_at)
  values (9901, 9901, 'pending', 'cod', 'x', 500, 100, 600, now(), now());
insert into public.shipping_addresses (order_id, name, email, phone, address, created_at, updated_at)
  values (9901, 'Pg Closing', 'pgtap-closing@example.com', '03009990001', '1 Closing Road', now(), now());

select is((select disabled_at from public.users where id = 9901), null::timestamp, 'an account is open until closed');

select throws_ok(
  $$ select public.close_customer_account(9901, 'someone@example.com') $$,
  '22023', null, 'a real address is never written as the placeholder'
);
select throws_ok(
  $$ select public.close_customer_account(9901, 'disabled-9902-abc@accounts.example.com') $$,
  '22023', null, 'nor another account''s placeholder'
);

select is(
  public.close_customer_account(9901, 'disabled-9901-0a1b2c3d4e5f@accounts.example.com') ->> 'closed',
  'true', 'closing an open account'
);
select results_eq(
  $$ select email, phone_number, auth_email, disabled_at is not null from public.users where id = 9901 $$,
  $$ values ('disabled-9901-0a1b2c3d4e5f@accounts.example.com'::varchar, null::varchar, null::text, true) $$,
  'frees the email and phone, drops the login address and records when'
);
select results_eq(
  $$ select name, address from public.users where id = 9901 $$,
  $$ values ('Pg Closing'::varchar, '1 Closing Road'::text) $$,
  'keeps the name and address'
);
select is((select count(*)::int from public.user_addresses where user_id = 9901), 1, 'keeps the saved addresses');
select results_eq(
  $$ select o.user_id, s.name, s.email, s.phone, s.address from public.orders o join public.shipping_addresses s on s.order_id = o.id where o.id = 9901 $$,
  $$ values (9901::bigint, 'Pg Closing'::varchar, 'pgtap-closing@example.com'::varchar, '03009990001'::varchar, '1 Closing Road'::text) $$,
  'keeps the orders, with the details saved with each'
);

select is(
  public.close_customer_account(9901, 'disabled-9901-ffffffffffff@accounts.example.com') ->> 'closed',
  'false', 'a closed account is closed once'
);
select is(
  (select email from public.users where id = 9901),
  'disabled-9901-0a1b2c3d4e5f@accounts.example.com'::varchar,
  'and keeps its first placeholder'
);

select lives_ok(
  $$ insert into public.users (id, email, name, phone_number) values (9902, 'pgtap-closing@example.com', 'Pg New', '03009990001') $$,
  'the freed email and phone register a new account'
);

select throws_ok(
  $$ update public.users set phone_number = '03009990002' where id = 9901 $$,
  '23514', null, 'a closed account can never hold a phone again'
);

select * from finish();
rollback;
