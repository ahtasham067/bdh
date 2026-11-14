-- Order instructions (20261011000002_order_instructions): optional plain text that create_order stores
-- with the order (blank or absent: null), at most 500 characters, and that a status change leaves alone.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select has_column('public', 'orders', 'instructions', 'orders have instructions');

insert into public.categories (id, name) values (9601, 'pgtap instructions');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock) values
  (9601, 9601, 'pgtap pencil', 20, 10, 100);
insert into public.users (id, email, name) values (9601, 'pgtap-instructions@example.com', 'Pg Instructions');

create temporary table pgtap_orders as
select key, (public.create_order(
  9601,
  ('{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"20","delivery_charges":"0","total":"20"' ||
    case key when 'given' then ',"instructions":"Call before coming.\nGate 2"' when 'blank' then ',"instructions":"   "' else '' end || '}')::jsonb,
  '[{"product_id":9601,"name":"pgtap pencil","price":"20","image":null,"quantity":1}]',
  null
) ->> 'order_id')::bigint as id
from (values ('given'), ('blank'), ('absent')) as keys(key);

select is((select instructions from public.orders where id = (select id from pgtap_orders where key = 'given')), E'Call before coming.\nGate 2',
  'create_order stores the instructions, line break kept');
select is((select instructions from public.orders where id = (select id from pgtap_orders where key = 'blank')), null, 'blank instructions are none');
select is((select instructions from public.orders where id = (select id from pgtap_orders where key = 'absent')), null,
  'a caller that sends none (the code already live) stores null');

update public.orders set status = 'delivered' where id = (select id from pgtap_orders where key = 'given');
select is((select instructions from public.orders where id = (select id from pgtap_orders where key = 'given')), E'Call before coming.\nGate 2',
  'a status change leaves them as they were');

select throws_ok(
  $$ update public.orders set instructions = repeat('a', 501) where id = (select id from pgtap_orders where key = 'given') $$,
  '23514', null, 'more than 500 characters are refused'
);
select lives_ok(
  $$ update public.orders set instructions = repeat('ب', 500) where id = (select id from pgtap_orders where key = 'given') $$,
  '500 characters (counted as characters, not bytes) are fine'
);

select * from finish();
rollback;
