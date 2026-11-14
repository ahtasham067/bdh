-- Delivery charge modes (lib/server/backend/delivery.ts).
-- * Fixed: fixed_delivery_charge, set by the admin; null means DELIVERY_STANDARD_CHARGE, as before.
-- * Distance: the road distance from the shop to the customer's pin (openrouteservice) at
--   delivery_rate_per_km, never less than delivery_min_charge, and no delivery beyond delivery_max_km.
-- Expand only: delivery_bands (20261007000001) stays while the code that reads it may still be live,
-- and "ready for distance" accepts either setup. A later migration drops the bands.

-- A distance setup from before this migration has bands only, which the new code can't price: back to
-- the fixed charge until the admin sets a rate (production holds none).
update public.store_settings set delivery_pricing = 'flat' where delivery_pricing = 'distance';

alter table public.store_settings
  drop constraint store_settings_distance_ready_check,
  add column fixed_delivery_charge numeric(10, 2),
  add column delivery_rate_per_km numeric(10, 2),
  add column delivery_min_charge numeric(10, 2),
  add column delivery_max_km numeric(6, 2),
  add constraint store_settings_fixed_delivery_charge_check check (fixed_delivery_charge >= 0),
  add constraint store_settings_delivery_rate_check check (delivery_rate_per_km >= 0),
  add constraint store_settings_delivery_min_charge_check check (delivery_min_charge >= 0),
  add constraint store_settings_delivery_max_km_check check (delivery_max_km > 0 and delivery_max_km <= 100),
  add constraint store_settings_distance_ready_check check (
    delivery_pricing = 'flat'
    or (
      store_latitude is not null
      and (
        jsonb_array_length(delivery_bands) > 0
        or (delivery_rate_per_km is not null and delivery_min_charge is not null and delivery_max_km is not null)
      )
    )
  );

comment on column public.orders.delivery_distance_km is 'Road distance (km) from the shop to the delivery pin, for orders priced by distance.';
