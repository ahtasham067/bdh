-- Orders of packs (20260929000001_order_item_packs): the item records its pack size, and revenue
-- counts the pack's margin and its pieces. Items without a pack keep the Rails arithmetic.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

insert into public.categories (id, name) values (9201, 'pgtap packs');
insert into public.products (id, category_id, name, selling_price, purchasing_price, stock, sell_pack, pack_size, pack_price) values
  (9201, 9201, 'pgtap pencil', 20, 10, 100, true, 10, 180);
insert into public.users (id, email, name) values (9201, 'pgtap-packs@example.com', 'Pg Packs');

create temporary table pgtap_order as
select (public.create_order(
  9201,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"420","delivery_charges":"89","total":"509"}',
  '[{"product_id":9201,"name":"pgtap pencil (Pack of 10)","price":"180","image":null,"quantity":2,"pack_size":10},{"product_id":9201,"name":"pgtap pencil","price":"20","image":null,"quantity":3}]',
  null
) ->> 'order_id')::bigint as id;

select results_eq(
  $$ select pack_size from public.order_items where order_id = (select id from pgtap_order) order by id $$,
  $$ values (10), (null::integer) $$,
  'an item bought as a pack records its pack size; a single piece has none'
);

select results_eq(
  $$ select quantity, amount from public.revenues where order_id = (select id from pgtap_order) order by id $$,
  $$ values (20, 160.00::numeric), (3, 30.00::numeric) $$,
  'two packs of 10 count 20 pieces and (180 - 10 x 10) x 2; three single pieces (20 - 10) x 3'
);

select throws_ok(
  $$ insert into public.order_items (order_id, name, price, quantity, pack_size, created_at, updated_at)
     values ((select id from pgtap_order), 'x', 1, 1, 1, now(), now()) $$,
  '23514', null,
  'a pack holds at least two pieces'
);

update public.products set pack_price = 90 where id = 9201;
create temporary table pgtap_loss as
select (public.create_order(
  9201,
  '{"status":"pending","payment_method":"cod","delivery_slot":"today-11:00-AM","subtotal":"90","delivery_charges":"89","total":"179"}',
  '[{"product_id":9201,"name":"pgtap pencil (Pack of 10)","price":"90","image":null,"quantity":1,"pack_size":10}]',
  null
) ->> 'order_id')::bigint as id;
select results_eq(
  $$ select amount from public.revenues where order_id = (select id from pgtap_loss) $$,
  $$ values (-10.00::numeric) $$,
  'a pack sold below the cost of its pieces records the loss, and the order goes through'
);

select * from finish();
rollback;
