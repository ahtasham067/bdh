-- Delivery charges from the courier's rate card (Leopards COD tariff, the owner's contract, Appendix B;
-- docs/DELIVERY_AND_GUEST_CHECKOUT.md). Three services, each priced by the parcel's weight: weight slabs
-- ("up to" a weight, a price for the shop's own city and one for everywhere else), then a price for each
-- further step (1 kg) above the last slab, plus a fuel surcharge and GST as percentages. The backend
-- prices all three for the cart's weight and the customer's city and charges the cheapest
-- (lib/server/courier-tariff.ts holds the formula); the admin edits every value in Store → Delivery
-- charges. Stored in the one settings row, so a reset (supabase/seed.sql) brings back the contract's
-- values through the column defaults.
--
-- The card (jsonb), per service express / economy / overland:
--   { "zoned": bool,                      -- separate prices for the origin city and other cities
--     "slabs": [{ "upToGrams": int, "local": money, "other": money }, ...],  -- 1 to 10, limits ascending
--     "extraStepGrams": int, "extraLocal": money, "extraOther": money,      -- each step above the last slab
--     "fuelPercent": pct, "gstPercent": pct }
-- money: 0 to 100000 rupees, at most 2 decimals; pct: 0 to 100, at most 2 decimals. A service that isn't
-- zoned has the same price in both columns.
--
-- Also: the origin city (the shop's own city: the "local" prices) and the default weight counted for a
-- product without one. Only an admin who may change delivery (lib/admin-permissions.ts `delivery.update`)
-- saves them, through save_delivery_charges.
--
-- Expand only: new columns with defaults (every existing row passes their checks) and new functions. The
-- code already live reads none of them. The check calls courier_rate_card_valid, so service_role (every
-- writer of store_settings) can run it.

create function public.courier_rate_card_valid(p_card jsonb) returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_code text;
  v_service jsonb;
  v_slab jsonb;
  v_rule record;
  v_item jsonb;
  v_value numeric;
  v_previous numeric;
  v_zoned boolean;
begin
  if p_card is null or jsonb_typeof(p_card) <> 'object' then
    return false;
  end if;
  if (select count(*) from jsonb_object_keys(p_card)) <> 3 then
    return false;
  end if;
  foreach v_code in array array['express', 'economy', 'overland'] loop
    v_service := p_card -> v_code;
    if v_service is null or jsonb_typeof(v_service) <> 'object' then
      return false;
    end if;
    if jsonb_typeof(v_service -> 'zoned') is distinct from 'boolean' then
      return false;
    end if;
    v_zoned := (v_service ->> 'zoned')::boolean;

    -- The service's own numbers: the step above the last slab, its prices and the two percentages.
    for v_rule in
      select * from (values
        ('extraStepGrams', 1::numeric, 1000000::numeric, 0),
        ('extraLocal', 0::numeric, 100000::numeric, 2),
        ('extraOther', 0::numeric, 100000::numeric, 2),
        ('fuelPercent', 0::numeric, 100::numeric, 2),
        ('gstPercent', 0::numeric, 100::numeric, 2)
      ) as r(key, min, max, scale)
    loop
      v_item := v_service -> v_rule.key;
      if v_item is null or jsonb_typeof(v_item) <> 'number' then
        return false;
      end if;
      v_value := v_item::numeric;
      if v_value < v_rule.min or v_value > v_rule.max or v_value <> round(v_value, v_rule.scale) then
        return false;
      end if;
    end loop;
    if not v_zoned and (v_service -> 'extraLocal')::numeric <> (v_service -> 'extraOther')::numeric then
      return false;
    end if;

    -- The slabs: 1 to 10, each limit above the one before, each with its two prices.
    if jsonb_typeof(v_service -> 'slabs') is distinct from 'array'
       or jsonb_array_length(v_service -> 'slabs') not between 1 and 10 then
      return false;
    end if;
    v_previous := 0;
    for v_slab in select value from jsonb_array_elements(v_service -> 'slabs') loop
      if jsonb_typeof(v_slab) <> 'object' then
        return false;
      end if;
      for v_rule in
        select * from (values
          ('upToGrams', 1::numeric, 1000000::numeric, 0),
          ('local', 0::numeric, 100000::numeric, 2),
          ('other', 0::numeric, 100000::numeric, 2)
        ) as r(key, min, max, scale)
      loop
        v_item := v_slab -> v_rule.key;
        if v_item is null or jsonb_typeof(v_item) <> 'number' then
          return false;
        end if;
        v_value := v_item::numeric;
        if v_value < v_rule.min or v_value > v_rule.max or v_value <> round(v_value, v_rule.scale) then
          return false;
        end if;
      end loop;
      if (v_slab -> 'upToGrams')::numeric <= v_previous then
        return false;
      end if;
      v_previous := (v_slab -> 'upToGrams')::numeric;
      if not v_zoned and (v_slab -> 'local')::numeric <> (v_slab -> 'other')::numeric then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end;
$$;

revoke all on function public.courier_rate_card_valid(jsonb) from public, anon, authenticated;
grant execute on function public.courier_rate_card_valid(jsonb) to service_role;

alter table public.store_settings
  add column courier_rate_card jsonb not null default '{
    "express": {"zoned": true, "slabs": [{"upToGrams": 250, "local": 100, "other": 150}, {"upToGrams": 500, "local": 100, "other": 160}, {"upToGrams": 1000, "local": 120, "other": 180}], "extraStepGrams": 1000, "extraLocal": 60, "extraOther": 100, "fuelPercent": 15, "gstPercent": 16},
    "economy": {"zoned": false, "slabs": [{"upToGrams": 5000, "local": 400, "other": 400}], "extraStepGrams": 1000, "extraLocal": 80, "extraOther": 80, "fuelPercent": 15, "gstPercent": 16},
    "overland": {"zoned": false, "slabs": [{"upToGrams": 10000, "local": 500, "other": 500}], "extraStepGrams": 1000, "extraLocal": 50, "extraOther": 50, "fuelPercent": 15, "gstPercent": 16}
  }'::jsonb,
  add column courier_origin_city character varying(100) not null default 'Sahiwal',
  add column default_weight_grams integer not null default 500,
  add constraint store_settings_courier_rate_card_check check (public.courier_rate_card_valid(courier_rate_card)),
  add constraint store_settings_courier_origin_city_check check (char_length(btrim(courier_origin_city)) between 1 and 100),
  add constraint store_settings_default_weight_grams_check check (default_weight_grams between 1 and 100000);

-- The delivery.update rule of lib/admin-permissions.ts: an active super admin or admin, or a staff account
-- with the Delivery section.
create function public.admin_can_manage_delivery(p_admin_id bigint) returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from public.admin_users a
     where a.id = p_admin_id
       and a.active
       and (a.role in ('super_admin', 'admin')
            or (a.role = 'staff' and 'delivery' = any (coalesce(a.permissions, '{}'::text[]))))
  );
$$;

-- The admin's Delivery charges page saves the rate card, the origin city, the default weight and the
-- free-delivery threshold together. The backend checks them first (lib/courier-rate-card.ts) and asks
-- for the right (auth.ts); this is the guard for any other caller.
create function public.save_delivery_charges(
  p_admin_id bigint,
  p_rate_card jsonb,
  p_origin_city text,
  p_default_weight_grams integer,
  p_free_delivery_threshold numeric
) returns void
language plpgsql
set search_path = ''
as $$
begin
  if not public.admin_can_manage_delivery(p_admin_id) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  insert into public.store_settings (id, courier_rate_card, courier_origin_city, default_weight_grams, free_delivery_threshold, updated_at)
  values (1, p_rate_card, btrim(p_origin_city), p_default_weight_grams, p_free_delivery_threshold, now() at time zone 'utc')
  on conflict (id) do update set
    courier_rate_card = excluded.courier_rate_card,
    courier_origin_city = excluded.courier_origin_city,
    default_weight_grams = excluded.default_weight_grams,
    free_delivery_threshold = excluded.free_delivery_threshold,
    updated_at = excluded.updated_at;
end;
$$;

revoke all on function
  public.admin_can_manage_delivery(bigint),
  public.save_delivery_charges(bigint, jsonb, text, integer, numeric)
from public, anon, authenticated;

grant execute on function
  public.admin_can_manage_delivery(bigint),
  public.save_delivery_charges(bigint, jsonb, text, integer, numeric)
to service_role;
