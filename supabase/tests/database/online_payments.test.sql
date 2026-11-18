-- Online payments (20261115000010_online_payments): an order awaiting payment, paid once (idempotent),
-- or released (stock given back, revenue removed).
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

-- Only the backend reaches the new tables and functions.
select is((select relrowsecurity from pg_class where oid = 'public.payments'::regclass), true, 'payments has row level security');
select is((select relrowsecurity from pg_class where oid = 'public.payment_events'::regclass), true, 'payment_events has row level security');
select ok(not has_table_privilege('anon', 'public.payments', 'select'), 'anon cannot read payments');
select ok(not has_table_privilege('authenticated', 'public.payment_events', 'select'), 'authenticated cannot read payment events');
select ok(not has_function_privilege('anon', 'public.mark_payment_paid(bigint, numeric, text, text, text, text)', 'execute'), 'anon cannot mark a payment paid');
select ok(not has_function_privilege('authenticated', 'public.release_unpaid_order(bigint, text, text)', 'execute'), 'nor release an order');

-- Product 1 tracks its stock; an online order of 3 takes 3 pieces and records revenue.
update public.products set track_stock_quantity = true, stock = 10 where id = 1;
create temp table t_order as
select (public.create_order(
  (select min(id) from public.users),
  '{"status": "pending", "payment_method": "payfast_card", "delivery_slot": "x", "subtotal": "150.00", "delivery_charges": "0",
    "total": "150.00", "payment_status": "pending_payment", "payment_expires_at": "2030-01-01 10:00:00"}'::jsonb,
  '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 3}]'::jsonb,
  null
)->>'order_id')::bigint as id;
select is((select payment_status from public.orders where id = (select id from t_order)), 'pending_payment'::varchar, 'create_order stores the payment status');
select is((select payment_expires_at from public.orders where id = (select id from t_order)), '2030-01-01 10:00:00'::timestamp, 'and the deadline');
select is((select stock from public.products where id = 1), 7, 'the stock is reserved');

-- Constraints.
select throws_ok($$ update public.orders set payment_status = 'maybe' where id = (select id from t_order) $$, '23514', null, 'payment statuses are a fixed list');
select throws_ok(
  $$ insert into public.payments (order_id, provider, method, basket_id, amount) values ((select id from t_order), 'payfast', 'bitcoin', 'BDH-T-00000001', 150) $$,
  '23514', null, 'methods are a fixed list'
);
select throws_ok(
  $$ insert into public.payments (order_id, provider, method, basket_id, amount) values ((select id from t_order), 'payfast', 'card', 'bad id!', 150) $$,
  '23514', null, 'basket ids are plain references'
);

insert into public.payments (id, order_id, provider, method, basket_id, amount) values (9001, (select id from t_order), 'payfast', 'card', 'BDH-T-00000001', 150);
insert into public.payments (id, order_id, provider, method, basket_id, amount) values (9002, (select id from t_order), 'payfast', 'card', 'BDH-T-00000002', 150);

-- A wrong amount pays nothing.
select is(public.mark_payment_paid(9001, 149.00, 'TX1', 'Card', '000', 'notify')->>'result', 'amount_mismatch', 'a different amount is refused');
select is((select payment_status from public.orders where id = (select id from t_order)), 'pending_payment'::varchar, 'and the order still awaits payment');

-- Paid: the order is paid and Approved.
select is(public.mark_payment_paid(9001, 150.00, 'TX1', 'Card', '000', 'notify')->>'result', 'paid', 'the full amount pays the order');
select is((select row(payment_status, status)::text from public.orders where id = (select id from t_order)), '(paid,approved)', 'which turns Approved');
-- Replayed: nothing changes.
select is(public.mark_payment_paid(9001, 150.00, 'TX1', 'Card', '000', 'notify')->>'result', 'already_paid', 'a replayed notice is a no-op');
-- The same PayFast transaction can't pay another attempt.
select throws_ok($$ update public.payments set provider_txn_id = 'TX1' where id = 9002 $$, '23505', null, 'one transaction, one attempt');
-- A second capture for the paid order is recorded for a refund, not counted.
select is(public.mark_payment_paid(9002, 150.00, 'TX2', 'Card', '000', 'notify')->>'result', 'duplicate', 'a second capture is a duplicate');
select is((select count(*)::integer from public.payments where order_id = (select id from t_order) and status = 'paid'), 1, 'one paid payment per order');
-- A paid order isn't released.
select is(public.release_unpaid_order((select id from t_order), 'expired', 'expire')->>'result', 'not_pending', 'a paid order is not released');
select is((select stock from public.products where id = 1), 7, 'and keeps its stock');

-- Another order, released: stock back, revenue gone, cancelled; a late capture is flagged.
create temp table t_other as
select (public.create_order(
  (select min(id) from public.users),
  '{"status": "pending", "payment_method": "payfast_easypaisa", "delivery_slot": "x", "subtotal": "100.00", "delivery_charges": "0",
    "total": "100.00", "payment_status": "pending_payment"}'::jsonb,
  '[{"product_id": 1, "name": "Blue Ball Pen", "price": "50.00", "quantity": 2}]'::jsonb,
  null
)->>'order_id')::bigint as id;
insert into public.payments (id, order_id, provider, method, basket_id, amount) values (9003, (select id from t_other), 'payfast', 'easypaisa', 'BDH-T-00000003', 100);
select is(public.release_unpaid_order((select id from t_other), 'expired', 'expire')->>'result', 'released', 'an unpaid order is released');
select is(
  (select row((select stock from public.products where id = 1), (select count(*) from public.revenues where order_id = (select id from t_other)),
              (select status from public.orders where id = (select id from t_other)), (select status from public.payments where id = 9003))::text),
  '(7,0,cancelled,expired)',
  'its stock is back, its revenue gone, the order cancelled and its attempt expired'
);
select is(public.release_unpaid_order((select id from t_other), 'expired', 'expire')->>'result', 'not_pending', 'releasing twice changes nothing');
select is(public.mark_payment_paid(9003, 100.00, 'TX3', 'Easypaisa', '000', 'notify')->>'result', 'late', 'a capture after the release is flagged as late');

select * from finish();
rollback;
