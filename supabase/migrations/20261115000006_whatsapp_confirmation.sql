-- WhatsApp order confirmation (added after the port): after a customer's or a guest's order, the shop
-- sends a WhatsApp template message with Confirm and Cancel buttons (lib/server/whatsapp.ts); the
-- customer's tap comes back through Meta's webhook (app/api/whatsapp/webhook). Confirm turns a pending
-- order into approved; Cancel marks it declined for the shop to call.
--
-- * whatsapp_status: sent (the message went out), failed (it couldn't be sent), confirmed, declined;
--   null when nothing was sent (staff's phone orders, older orders, WhatsApp not set up).
-- * whatsapp_message_id: Meta's id of the message sent.
-- * whatsapp_confirmed_at: when the customer confirmed (UTC, like every timestamp).
--
-- Expand only: nullable columns the code already live never reads.

alter table public.orders
  add column whatsapp_status character varying,
  add column whatsapp_message_id character varying,
  add column whatsapp_confirmed_at timestamp(6) without time zone,
  add constraint orders_whatsapp_status_check check (whatsapp_status is null or whatsapp_status in ('sent', 'failed', 'confirmed', 'declined')),
  add constraint orders_whatsapp_message_id_check check (whatsapp_message_id is null or char_length(whatsapp_message_id) <= 200);
