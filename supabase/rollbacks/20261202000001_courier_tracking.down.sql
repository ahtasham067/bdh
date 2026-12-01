-- Rollback of 20261202000001_courier_tracking.sql, run by hand only once the code that reads it is gone.
-- The record of tracking messages sent, Leopards' booking answers and the returned-parcel alerts are lost.
begin;

drop table if exists public.whatsapp_messages;

alter table public.shipments
  drop column if exists returned_alerted_at,
  drop constraint if exists shipments_booking_response_check,
  drop column if exists booking_response;

commit;
