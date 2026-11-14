-- Guest checkout (20261007000002_guest_orders): an order without a user keeps its token hash and its
-- own shipping address (email optional); orders of customers are placed exactly as before.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select col_is_null('public', 'orders', 'user_id', 'an order may have no user (a guest)');
select col_is_null('public', 'shipping_addresses', 'email', 'a shipping address may have no email');
select has_column('public', 'orders', 'guest_token_hash', 'orders keep the hash of a guest link token');

insert into public.categories (id, name) values (9601, 'pgtap guests');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values
  (9601, 9601, 'pgtap guest pen', 50, 20, 100);
insert into public.users (id, email, name) values (9601, 'pgtap-guests@example.com', 'Pg Guests');

create temporary table pgtap_orders as
select 'customer' as name, (public.create_order(
  9601,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"50","delivery_charges":"89","total":"139","guest_token_hash":"ignored"}',
  '[{"product_id":9601,"name":"pgtap guest pen","price":"50","image":null,"quantity":1}]',
  '{"name":"Pg Guests","email":"pgtap-guests@example.com","phone":"03001112223","address":"Street 1","city":null,"zip_code":null}'
) ->> 'order_id')::bigint as id
union all
select 'guest', (public.create_order(
  null,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"50","delivery_charges":"89","total":"139","guest_token_hash":"abc123"}',
  '[{"product_id":9601,"name":"pgtap guest pen","price":"50","image":null,"quantity":1}]',
  '{"name":"Walk In","email":null,"phone":"03009998887","address":"House 4, Street 9, Farid Town","city":null,"zip_code":null}'
) ->> 'order_id')::bigint;

select results_eq(
  $$ select o.user_id, o.guest_token_hash, s.email, s.phone
     from public.orders o join pgtap_orders t on t.id = o.id join public.shipping_addresses s on s.order_id = o.id
     order by t.name $$,
  $$ values (9601::bigint, null::text, 'pgtap-guests@example.com'::varchar, '03001112223'::varchar),
            (null::bigint, 'abc123'::text, null::varchar, '03009998887'::varchar) $$,
  'a customer order is linked to its user (no token kept); a guest order keeps its token hash and address'
);

select is(
  (select stock from public.products where id = 9601), 98, 'guest orders take stock like any other'
);

select throws_ok(
  $$ select public.create_order(
       null,
       '{"status":"pending","payment_method":"cod","delivery_slot":"x","subtotal":"50","delivery_charges":"89","total":"139","guest_token_hash":"abc"}',
       '[{"product_id":9601,"name":"pgtap guest pen","price":"50","image":null,"quantity":1}]',
       null) $$,
  '23514', null, 'a guest order without an address is refused'
);
select throws_ok(
  $$ select public.create_order(
       null,
       '{"status":"pending","payment_method":"cod","delivery_slot":"x","subtotal":"50","delivery_charges":"89","total":"139"}',
       '[{"product_id":9601,"name":"pgtap guest pen","price":"50","image":null,"quantity":1}]',
       '{"name":"A","phone":"03001234567","address":"Somewhere far"}') $$,
  '23514', null, 'a guest order without a token hash is refused'
);
select throws_ok(
  $$ insert into public.orders (user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, created_at, updated_at)
     values (null, 'pending', 'cod', 'x', 1, 0, 1, now(), now()) $$,
  '23514', null, 'no order without a user or a token hash'
);

select ok(
  not has_function_privilege('anon', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute')
    and not has_function_privilege('authenticated', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute')
    and has_function_privilege('service_role', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute'),
  'grants unchanged: only the backend can place orders'
);

select * from finish();
rollback;
