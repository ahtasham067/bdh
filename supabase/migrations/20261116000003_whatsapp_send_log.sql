-- WhatsApp confirmation, what happened to each message (lib/server/whatsapp.ts): the admin's order page
-- shows why a confirmation didn't arrive and can send it again.
--
-- * whatsapp_error: Meta's refusal (or ours: no WhatsApp number), short, for the admin; null once sent.
-- * whatsapp_attempts / whatsapp_last_attempt_at: how many sends were tried, and when the last was.
-- * whatsapp_delivery: what Meta reported afterwards (status webhooks): sent, delivered, read, failed.
--
-- Expand only: nullable columns, or a constant default, that the code already live never reads.
-- Rollback (by hand, once no deployed code reads them):
--   alter table public.orders drop column whatsapp_delivery, drop column whatsapp_last_attempt_at,
--     drop column whatsapp_attempts, drop column whatsapp_error;

alter table public.orders
  add column whatsapp_error character varying,
  add column whatsapp_attempts smallint not null default 0,
  add column whatsapp_last_attempt_at timestamp(6) without time zone,
  add column whatsapp_delivery character varying,
  add constraint orders_whatsapp_error_length check (whatsapp_error is null or char_length(whatsapp_error) <= 500),
  add constraint orders_whatsapp_attempts_range check (whatsapp_attempts between 0 and 1000),
  add constraint orders_whatsapp_delivery_check check (whatsapp_delivery is null or whatsapp_delivery in ('sent', 'delivered', 'read', 'failed'));

-- Status webhooks find the order by Meta's message id.
create index index_orders_on_whatsapp_message_id on public.orders (whatsapp_message_id) where whatsapp_message_id is not null;
