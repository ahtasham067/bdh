-- WhatsApp confirmation, what happened to each message (20261116000003_whatsapp_send_log).
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select has_column('public', 'orders', 'whatsapp_error', 'orders keep why a confirmation was not sent');
select is((select count(*)::int from public.orders where whatsapp_attempts <> 0), 0, 'older orders count no attempts');
select lives_ok(
  $$update public.orders set whatsapp_status = 'failed', whatsapp_error = 'Meta error 132001: template not found',
      whatsapp_attempts = 1, whatsapp_last_attempt_at = now() at time zone 'utc', whatsapp_delivery = null
    where id = (select min(id) from public.orders)$$,
  'a failed send keeps its reason, its attempts and when'
);
select lives_ok(
  $$update public.orders set whatsapp_delivery = 'read' where id = (select min(id) from public.orders)$$,
  'a delivery status from Meta is kept'
);
select throws_ok(
  $$update public.orders set whatsapp_delivery = 'lost' where id = (select min(id) from public.orders)$$,
  '23514', null, 'an unknown delivery status is refused'
);
select throws_ok(
  $$update public.orders set whatsapp_error = repeat('x', 501) where id = (select min(id) from public.orders)$$,
  '23514', null, 'a reason is at most 500 characters'
);

select * from finish();
rollback;
