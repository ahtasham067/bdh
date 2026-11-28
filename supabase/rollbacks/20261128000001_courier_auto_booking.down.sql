-- Rollback of 20261128000001_courier_auto_booking.sql, run by hand only if automatic booking must be
-- taken out, and only once the code that reads it is gone. The switch, Leopards' shipment type names and
-- each shipment's attempts, retry time and service are lost. Shipments that need attention without a
-- courier city are given an empty one, so the old not-null rules hold again.
begin;

drop function if exists public.save_courier_booking_settings(bigint, boolean, jsonb);

alter table public.courier_cities
  drop constraint courier_cities_shipment_types_check,
  drop column shipment_types,
  drop column allow_as_destination,
  drop column allow_as_origin;

drop index if exists public.index_shipments_to_retry;

update public.shipments set destination_city_id = '' where destination_city_id is null;
update public.shipments set destination_city_name = '' where destination_city_name is null;

alter table public.shipments
  drop constraint shipments_active_has_city,
  alter column destination_city_name set not null,
  alter column destination_city_id set not null,
  drop constraint shipments_service_check,
  drop column shipment_type,
  drop column service,
  drop column retry_at,
  drop constraint shipments_attempts_check,
  drop column attempts,
  drop column auto;

alter table public.store_settings
  drop constraint store_settings_courier_shipment_types_check,
  drop column courier_shipment_types,
  drop column courier_auto_book;

drop function if exists public.courier_shipment_types_valid(jsonb);

commit;
