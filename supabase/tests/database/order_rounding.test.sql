-- Only a bill's final total is rounded (20261115000008_order_rounding): the order keeps the rounding
-- adjustment, so subtotal + delivery_charges + rounding_adjustment = total.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select has_column('public', 'orders', 'rounding_adjustment', 'orders have a rounding adjustment');
select col_default_is('public', 'orders', 'rounding_adjustment', '0', 'every order so far: none');

select is(
  public.create_order(
    (select min(id) from public.users),
    '{"status": "pending", "payment_method": "cod", "delivery_slot": "x", "subtotal": "256.50", "delivery_charges": "89.00",
      "rounding_adjustment": "0.50", "total": "346.00"}'::jsonb,
    '[{"product_id": 1, "name": "Blue Ball Pen", "price": "85.50", "quantity": 3, "original_price": "95.00"}]'::jsonb,
    null
  ) ? 'order_id',
  true,
  'create_order takes a rounded total and its adjustment'
);
select is(
  (select row(subtotal, delivery_charges, rounding_adjustment, total)::text from public.orders order by id desc limit 1),
  '(256.50,89.00,0.50,346.00)',
  'and stores them, adding up'
);
select is((select price from public.order_items order by id desc limit 1), 85.50::numeric(10,2), 'item prices keep their paisa');

-- The code already live never sends one: 0, as before.
select is(
  public.create_order(
    (select min(id) from public.users),
    '{"status": "pending", "payment_method": "cod", "delivery_slot": "x", "subtotal": "50.00", "delivery_charges": "0.00", "total": "50.00"}'::jsonb,
    '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 1}]'::jsonb,
    null
  ) ? 'order_id',
  true,
  'an order without one'
);
select is((select rounding_adjustment from public.orders order by id desc limit 1), 0.00::numeric(10,2), 'stores 0');

select throws_ok(
  $$ update public.orders set rounding_adjustment = 0.51 where id = (select max(id) from public.orders) $$,
  '23514', null, 'never more than half a rupee'
);

select * from finish();
rollback;
