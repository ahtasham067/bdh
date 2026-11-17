-- Refund notes on paid attempts (20261117000003_payment_refund_notes).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select has_column('public', 'payments', 'refund_amount', 'an attempt records a refund');
insert into public.orders (id, user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, payment_status, created_at, updated_at)
  values (9101, (select min(id) from public.users), 'approved', 'payfast_card', 'x', 500, 0, 500, 'paid', now(), now());
insert into public.payments (id, order_id, provider, method, basket_id, amount, currency, status)
  values (9101, 9101, 'payfast', 'card', 'PGTAP-REFUND-1', 500, 'PKR', 'paid'),
         (9102, 9101, 'payfast', 'card', 'PGTAP-REFUND-2', 500, 'PKR', 'failed');

select lives_ok(
  $$update public.payments set refund_amount = 200, refund_note = 'Broken box', refunded_at = now() where id = 9101$$,
  'a part refund of a paid attempt'
);
select throws_ok(
  $$update public.payments set refund_amount = 600 where id = 9101$$,
  '23514', null, 'never more than was paid'
);
select throws_ok(
  $$update public.payments set refund_amount = 100, refunded_at = now() where id = 9102$$,
  '23514', null, 'only a paid attempt is refunded'
);
select throws_ok(
  $$update public.payments set refund_amount = 0, refunded_at = now() where id = 9101$$,
  '23514', null, 'a refund is more than nothing'
);
select lives_ok(
  $$insert into public.payment_events (payment_id, order_id, source, outcome) values (9101, 9101, 'admin', 'refund_recorded')$$,
  'staff actions are payment events too'
);

select * from finish();
rollback;
