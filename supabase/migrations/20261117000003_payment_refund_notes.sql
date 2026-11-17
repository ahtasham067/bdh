-- Refund notes (docs/PAYMENTS.md): a refund is made in PayFast's merchant portal; staff record it here
-- on the paid attempt (how much, a note, who and when), so the order's page shows what was given back.
-- Nothing here moves money.
--
-- Expand only: new nullable columns, checks every existing row passes, and a wider event source check.

alter table public.payments
  add column refund_amount numeric(10, 2),
  add column refund_note character varying(500),
  add column refunded_at timestamp without time zone,
  add column refund_recorded_by bigint references public.admin_users (id) on delete set null,
  add constraint payments_refund_check check (
    refund_amount is null
    or (refund_amount > 0 and refund_amount <= amount and status in ('paid', 'paid_duplicate', 'paid_late') and refunded_at is not null)
  );

alter table public.payment_events drop constraint payment_events_source_check;
alter table public.payment_events add constraint payment_events_source_check
  check (source in ('start', 'notify', 'return', 'check', 'expire', 'cancel', 'admin'));
