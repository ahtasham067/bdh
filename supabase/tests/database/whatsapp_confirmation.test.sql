-- WhatsApp order confirmation (20261115000006): the order's confirmation status.
begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select has_column('public', 'orders', 'whatsapp_status', 'orders keep the WhatsApp confirmation status');
select lives_ok(
  $$update public.orders set whatsapp_status = 'confirmed', whatsapp_message_id = 'wamid.1', whatsapp_confirmed_at = now() at time zone 'utc'
    where id = (select min(id) from public.orders)$$,
  'a confirmed order keeps the message id and when'
);
select throws_ok(
  $$update public.orders set whatsapp_status = 'read' where id = (select min(id) from public.orders)$$,
  '23514', null, 'an unknown WhatsApp status is refused'
);
select is((select count(*)::int from public.orders where whatsapp_status is not null and id <> (select min(id) from public.orders)), 0, 'older orders have none');

select * from finish();
rollback;
