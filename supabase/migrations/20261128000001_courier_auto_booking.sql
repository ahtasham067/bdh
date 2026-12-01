-- Automatic courier booking (docs/COURIER.md): when the admin switches it on, every delivery order is
-- booked with Leopards right after it is saved (or once paid, for an order paid online), never blocking
-- the order. A booking that fails for a passing reason (the courier timed out or was down) is tried
-- again by the courier-sync cron, up to 3 attempts in all; one that needs a person (a city Leopards
-- doesn't list, a service without Leopards' name) waits for staff, marked "needs attention".
--
-- Expand only: new columns with defaults, a relaxed not-null (a booking that needs attention may have no
-- courier city yet; a booked one still must), and a function to save the settings. The code live before
-- this release never reads the new columns.

-- Leopards' name for each of our services (lib/courier-rate-card.ts COURIER_SERVICES), as its booking
-- call's shipment_type takes it. Leopards' document names only "overnight" (its default), so Economy and
-- Overland start blank: the admin types the names Leopards gives.
create or replace function public.courier_shipment_types_valid(p_types jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_types is not null
     and jsonb_typeof(p_types) = 'object'
     and (select array_agg(key order by key) from jsonb_object_keys(p_types) as keys(key)) = array['economy', 'express', 'overland']
     and not exists (
       select 1
         from jsonb_each(p_types) as entries(key, value)
        where jsonb_typeof(value) <> 'string'
           or (value #>> '{}') !~ '^[A-Za-z0-9 _-]{0,50}$'
     );
$$;

revoke all on function public.courier_shipment_types_valid(jsonb) from public, anon, authenticated;
grant execute on function public.courier_shipment_types_valid(jsonb) to service_role;

alter table public.store_settings
  add column courier_auto_book boolean not null default false,
  add column courier_shipment_types jsonb not null default '{"express": "overnight", "economy": "", "overland": ""}'::jsonb
    constraint store_settings_courier_shipment_types_check check (public.courier_shipment_types_valid(courier_shipment_types));

alter table public.shipments
  -- Booked by the automatic booking (no admin), not by staff.
  add column auto boolean not null default false,
  -- Tries so far: a retry reuses its row.
  add column attempts integer not null default 1 constraint shipments_attempts_check check (attempts between 1 and 100),
  -- When the cron may try a failed automatic booking again; null: it won't (booked, or needs a person).
  add column retry_at timestamp without time zone,
  -- Our service (the cheapest the order was charged for) and the name Leopards was sent for it.
  add column service character varying(20) constraint shipments_service_check check (service in ('express', 'economy', 'overland')),
  add column shipment_type character varying(50),
  alter column destination_city_id drop not null,
  alter column destination_city_name drop not null,
  add constraint shipments_active_has_city check (status not in ('booking', 'booked') or (destination_city_id is not null and destination_city_name is not null));

create index index_shipments_to_retry on public.shipments (retry_at) where status = 'failed' and auto and retry_at is not null;

-- What Leopards' city list says about each city (its getAllCities): whether parcels may go there, and the
-- shipment types it offers there. Null: not known (the mock, or a list cached before this release).
alter table public.courier_cities
  add column allow_as_origin boolean,
  add column allow_as_destination boolean,
  add column shipment_types jsonb constraint courier_cities_shipment_types_check check (shipment_types is null or jsonb_typeof(shipment_types) = 'array');

-- Saves the switch and the names together, for an admin allowed to change delivery (delivery.update,
-- admin_can_manage_delivery from 20261125000002); anyone else: 42501.
create or replace function public.save_courier_booking_settings(p_admin_id bigint, p_auto_book boolean, p_shipment_types jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.admin_can_manage_delivery(p_admin_id) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  insert into public.store_settings (id, courier_auto_book, courier_shipment_types, updated_at)
  values (1, p_auto_book, p_shipment_types, now() at time zone 'utc')
  on conflict (id) do update
    set courier_auto_book = excluded.courier_auto_book,
        courier_shipment_types = excluded.courier_shipment_types,
        updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.save_courier_booking_settings(bigint, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.save_courier_booking_settings(bigint, boolean, jsonb) to service_role;
