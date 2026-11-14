-- A manual order line's extra discount (20261115000004_manual_order_extras).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select is(
  public.create_order(
    (select min(id) from public.users),
    '{"status": "approved", "payment_method": "cod", "delivery_slot": "x", "subtotal": "90.00", "delivery_charges": "0.00", "total": "90.00"}'::jsonb,
    '[{"product_id": 1, "name": "Blue Ball Pen", "price": "45.00", "quantity": 2, "original_price": "50.00",
       "extra_discount_type": "percent", "extra_discount_value": "10.00", "extra_discount_amount": "5.00"}]'::jsonb,
    null
  ) ? 'order_id',
  true,
  'create_order takes a line with an extra discount'
);
select is(
  (select row(extra_discount_type, extra_discount_value, extra_discount_amount, price)::text from public.order_items order by id desc limit 1),
  '(percent,10.00,5.00,45.00)',
  'and stores how it was given'
);
select is((select status from public.orders order by id desc limit 1), 'approved'::varchar, 'manual orders are placed as approved');

-- Lines without one (every online order) store nulls; a half-given discount is refused.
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
select is((select extra_discount_type from public.order_items order by id desc limit 1), null, 'stores no extra discount');
select throws_ok(
  $$ update public.order_items set extra_discount_type = 'flat' where id = (select max(id) from public.order_items) $$,
  '23514', null, 'type, value and amount come together'
);

select * from finish();
rollback;
