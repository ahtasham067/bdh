-- Leopards' own city list is the shop's city list (docs/COURIER.md, "Cities"): checkout, saved addresses,
-- the manual order page and GET /cities offer only the cities in courier_cities that Leopards delivers
-- to. The list comes only from Leopards' getAllCities answer, saved by the admin's "Update Leopards
-- cities" button and the daily courier-sync cron; nothing else writes cities, and a fresh database has
-- none (checkout then offers pickup only). A refresh must never lose the list: a failed, empty or
-- suspiciously short answer keeps the saved one. courier_city_syncs records the last good refresh and the
-- last failure, for the admin.
--
-- Expand only: a new table and three functions. The code live before this release never reads them.

create table public.courier_city_syncs (
  provider character varying(20) primary key check (provider in ('leopards', 'mock')),
  -- The last refresh that replaced the list, and how many cities it saved.
  synced_at timestamp without time zone,
  city_count integer check (city_count is null or city_count >= 0),
  -- The last refresh tried, and why it failed (null once one succeeds).
  attempted_at timestamp without time zone not null default (now() at time zone 'utc'),
  error character varying(300)
);

alter table public.courier_city_syncs enable row level security;
revoke all on public.courier_city_syncs from anon, authenticated;
grant select, insert, update, delete on public.courier_city_syncs to service_role;

-- The usable cities of a courier's answer: an object with an id (1 to 20 characters) and a name (cut to
-- 100), its flags and shipment types when they have the right type; a city listed twice keeps its first
-- entry.
create or replace function public.courier_city_rows(p_cities jsonb)
returns table (city_id text, name text, allow_as_origin boolean, allow_as_destination boolean, shipment_types jsonb)
language sql
immutable
set search_path = ''
as $$
  select distinct on (usable.city_id) usable.city_id, usable.name, usable.allow_as_origin, usable.allow_as_destination, usable.shipment_types
  from (
    select
      btrim(item ->> 'id') as city_id,
      left(btrim(item ->> 'name'), 100) as name,
      case when jsonb_typeof(item -> 'allowAsOrigin') = 'boolean' then (item ->> 'allowAsOrigin')::boolean end as allow_as_origin,
      case when jsonb_typeof(item -> 'allowAsDestination') = 'boolean' then (item ->> 'allowAsDestination')::boolean end as allow_as_destination,
      case when jsonb_typeof(item -> 'shipmentTypes') = 'array' then item -> 'shipmentTypes' end as shipment_types,
      listed.position
    from jsonb_array_elements(case when jsonb_typeof(p_cities) = 'array' then p_cities else '[]'::jsonb end) with ordinality as listed(item, position)
    where jsonb_typeof(item) = 'object'
      and length(btrim(coalesce(item ->> 'id', ''))) between 1 and 20
      and btrim(coalesce(item ->> 'name', '')) <> ''
  ) as usable
  order by usable.city_id, usable.position;
$$;

-- Replaces a courier's saved cities with the list it just gave, in one transaction: every city upserted
-- (name, flags, shipment types), the ones no longer listed removed, and the refresh recorded. Refused
-- (22023, nothing changed) when the list holds no usable city ("empty_city_list"), or fewer than half the
-- cities saved now ("city_list_shrank"): a broken answer must not empty the shop's city list. Returns the
-- number of cities saved.
create or replace function public.replace_courier_cities(p_provider character varying, p_cities jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamp without time zone := now() at time zone 'utc';
  v_ids text[];
  v_saved integer;
begin
  if p_provider is null or p_provider not in ('leopards', 'mock') then
    raise exception 'unknown courier' using errcode = 'invalid_parameter_value';
  end if;
  select array_agg(given.city_id) into v_ids from public.courier_city_rows(p_cities) as given;
  if v_ids is null then
    raise exception 'empty_city_list' using errcode = 'invalid_parameter_value';
  end if;
  select count(*) into v_saved from public.courier_cities where provider = p_provider;
  if cardinality(v_ids) * 2 < v_saved then
    raise exception 'city_list_shrank' using errcode = 'invalid_parameter_value',
      detail = format('%s cities given, %s saved', cardinality(v_ids), v_saved);
  end if;

  insert into public.courier_cities (provider, city_id, name, allow_as_origin, allow_as_destination, shipment_types, updated_at)
  select p_provider, given.city_id, given.name, given.allow_as_origin, given.allow_as_destination, given.shipment_types, v_now
  from public.courier_city_rows(p_cities) as given
  on conflict (provider, city_id) do update
    set name = excluded.name,
        allow_as_origin = excluded.allow_as_origin,
        allow_as_destination = excluded.allow_as_destination,
        shipment_types = excluded.shipment_types,
        updated_at = excluded.updated_at;
  delete from public.courier_cities where provider = p_provider and city_id <> all (v_ids);

  insert into public.courier_city_syncs (provider, synced_at, city_count, attempted_at, error)
  values (p_provider, v_now, cardinality(v_ids), v_now, null)
  on conflict (provider) do update
    set synced_at = excluded.synced_at,
        city_count = excluded.city_count,
        attempted_at = excluded.attempted_at,
        error = null;
  return cardinality(v_ids);
end;
$$;

-- A refresh that failed: when and why, for the admin. The saved list and its last good refresh stay.
create or replace function public.record_courier_city_sync_failure(p_provider character varying, p_error text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_provider is null or p_provider not in ('leopards', 'mock') then
    raise exception 'unknown courier' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.courier_city_syncs (provider, attempted_at, error)
  values (p_provider, now() at time zone 'utc', left(coalesce(nullif(btrim(p_error), ''), 'The refresh failed.'), 300))
  on conflict (provider) do update
    set attempted_at = excluded.attempted_at,
        error = excluded.error;
end;
$$;

revoke all on function public.courier_city_rows(jsonb) from public, anon, authenticated;
revoke all on function public.replace_courier_cities(character varying, jsonb) from public, anon, authenticated;
revoke all on function public.record_courier_city_sync_failure(character varying, text) from public, anon, authenticated;
grant execute on function public.courier_city_rows(jsonb) to service_role;
grant execute on function public.replace_courier_cities(character varying, jsonb) to service_role;
grant execute on function public.record_courier_city_sync_failure(character varying, text) to service_role;
