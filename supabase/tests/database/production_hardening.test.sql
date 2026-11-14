-- Rate limits, admin roles and soft delete (20261001000001_production_hardening).
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

-- Rate limits: shared counters the backend alone can use.
select ok(
  not has_function_privilege('anon', 'public.rate_limit_hit(text, integer, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.rate_limit_hit(text, integer, integer)', 'execute')
  and has_function_privilege('service_role', 'public.rate_limit_hit(text, integer, integer)', 'execute')
  and has_function_privilege('service_role', 'public.rate_limit_blocked(text, integer, integer)', 'execute')
  and has_function_privilege('service_role', 'public.rate_limit_clear(text)', 'execute'),
  'the rate limit functions are for the service role only'
);
select results_eq(
  $$ select public.rate_limit_hit('pgtap:ip', 2, 60) from generate_series(1, 3) $$,
  $$ values (true), (true), (false) $$,
  'a key may be hit up to its limit within the window'
);
select ok(public.rate_limit_blocked('pgtap:ip', 2, 60), 'a key at its limit is blocked');
select ok(not public.rate_limit_blocked('pgtap:other', 2, 60), 'a key never hit is not');
update public.rate_limits set window_start = clock_timestamp() - interval '2 minutes' where key = 'pgtap:ip';
select ok(public.rate_limit_hit('pgtap:ip', 2, 60) and not public.rate_limit_blocked('pgtap:ip', 2, 60), 'a new window starts over');
select public.rate_limit_clear('pgtap:ip');
select is((select count(*)::int from public.rate_limits where key = 'pgtap:ip'), 0, 'clearing forgets the key');

-- Admin roles.
select throws_ok(
  $$ insert into public.admin_users (username, email, role, created_at, updated_at) values ('pgtap-root', 'pgtap-root@example.com', 'root', now(), now()) $$,
  '23514', null, 'only super_admin, admin and stock_manager are roles'
);
select lives_ok(
  $$ insert into public.admin_users (id, username, email, role, created_at, updated_at) values (9401, 'pgtap-owner', 'pgtap-owner@example.com', 'super_admin', now(), now()) $$,
  'super_admin is a role'
);

-- Soft delete: an archived product keeps its row, sizes and order items, but leaves the views.
insert into public.categories (id, name) values (9401, 'pgtap archive');
insert into public.users (id, email, name) values (9401, 'pgtap-archive@example.com', 'Pg Archive');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values
  (9401, 9401, 'pgtap kept', 10, 5, 20),
  (9402, 9401, 'pgtap sized archived', 30, 15, 0);
insert into public.product_sizes (id, product_id, size_name, size_code, price, selling_price, purchasing_price, stock, position, created_at, updated_at)
  values (9401, 9402, 'Only', 'O', 30, 30, 15, 9, 1, now(), now());
update public.products set has_sizes = true, default_size_id = 9401 where id = 9402;
update public.products set deleted_at = now() at time zone 'utc', deleted_by = 9401 where id = 9402;

select is(
  (select count(*)::int from public.products_api where id in (9401, 9402)),
  1,
  'an archived product is not in products_api'
);
select is((select count(*)::int from public.product_sizes_api where id = 9401), 0, 'nor are its sizes in product_sizes_api');
select is((select count(*)::int from public.product_sizes where product_id = 9402), 1, 'its sizes are kept');

select is(
  (public.create_order(9401, '{"status":"pending","payment_method":"cod","delivery_slot":"x","subtotal":"30","delivery_charges":"0","total":"30"}',
    '[{"product_id":9402,"product_size_id":9401,"name":"pgtap sized archived (Only)","price":"30","quantity":1}]', null) -> 'stock_errors'),
  '[{"size_id": 9401, "available": 0, "product_id": 9402}]'::jsonb,
  'an order for an archived product is refused, and nothing is written'
);
select is((select stock from public.product_sizes where id = 9401), 9, 'its stock is untouched');
select ok(
  (public.create_order(9401, '{"status":"pending","payment_method":"cod","delivery_slot":"x","subtotal":"10","delivery_charges":"0","total":"10"}',
    '[{"product_id":9401,"name":"pgtap kept","price":"10","quantity":1}]', null) ? 'order_id'),
  'a live product is still ordered'
);

-- An archived category's name can be used again.
update public.categories set deleted_at = now() at time zone 'utc' where id = 9401;
select lives_ok(
  $$ insert into public.categories (name) values ('pgtap archive') $$,
  'a live category may take the name of an archived one'
);

select * from finish();
rollback;
