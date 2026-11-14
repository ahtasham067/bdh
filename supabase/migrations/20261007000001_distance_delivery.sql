-- Delivery priced by distance from the shop (lib/server/backend/delivery.ts).
-- * store_settings: how delivery is priced. 'flat' (the default) is the standard charge
--   (DELIVERY_STANDARD_CHARGE) as before; 'distance' prices by the straight-line distance from the
--   shop's location to the customer's pin, in bands ([{"upToKm": 2, "charge": 70}, ...], ascending).
--   Beyond the last band there is no delivery.
-- * orders: the delivery pin and its distance from the shop, for orders priced by distance (null
--   otherwise, and for every older order).

alter table public.store_settings
  add column delivery_pricing text not null default 'flat',
  add column store_latitude numeric(9, 6),
  add column store_longitude numeric(9, 6),
  add column delivery_bands jsonb not null default '[]'::jsonb,
  add constraint store_settings_delivery_pricing_check check (delivery_pricing in ('flat', 'distance')),
  add constraint store_settings_store_location_check check (
    (store_latitude is null) = (store_longitude is null)
    and coalesce(store_latitude between -90 and 90 and store_longitude between -180 and 180, true)
  ),
  add constraint store_settings_delivery_bands_check check (jsonb_typeof(delivery_bands) = 'array'),
  add constraint store_settings_distance_ready_check check (
    delivery_pricing = 'flat' or (store_latitude is not null and jsonb_array_length(delivery_bands) > 0)
  );

alter table public.orders
  add column delivery_latitude numeric(9, 6),
  add column delivery_longitude numeric(9, 6),
  add column delivery_distance_km numeric(6, 2),
  add constraint orders_delivery_location_check check ((delivery_latitude is null) = (delivery_longitude is null));

-- create_order, as in 20261002000001, also storing the delivery pin and distance (null when a caller
-- sends none, as the code before this migration does).
create or replace function public.create_order(p_user_id bigint, p_order jsonb, p_items jsonb, p_address jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_order_id bigint;
  v_now timestamp := now() at time zone 'utc';
  v_pool record;
  v_stock integer;
  v_tracked boolean;
  v_archived boolean;
  v_short jsonb := '[]'::jsonb;
  v_item record;
begin
  -- Lock the pools in a fixed order (no deadlocks between concurrent orders), then check them.
  for v_pool in
    select (item->>'product_id')::bigint as product_id,
           nullif(item->>'product_size_id', '')::bigint as size_id,
           sum((item->>'quantity')::integer * coalesce(nullif(item->>'pack_size', '')::integer, 1)) as pieces
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as items(item)
    where item->>'product_id' is not null
    group by 1, 2
    order by 1, 2 nulls first
  loop
    if v_pool.size_id is null then
      select p.stock, p.track_stock_quantity, p.deleted_at is not null into v_stock, v_tracked, v_archived
      from public.products p where p.id = v_pool.product_id for update;
    else
      select s.stock, p.track_stock_quantity, p.deleted_at is not null into v_stock, v_tracked, v_archived
      from public.product_sizes s join public.products p on p.id = s.product_id
      where s.id = v_pool.size_id for update of s;
    end if;
    continue when not found;
    if v_archived or (v_tracked and v_stock < v_pool.pieces) then
      v_short := v_short || jsonb_build_object(
        'product_id', v_pool.product_id, 'size_id', v_pool.size_id, 'available', case when v_archived then 0 else v_stock end
      );
    end if;
  end loop;
  if jsonb_array_length(v_short) > 0 then
    return jsonb_build_object('stock_errors', v_short);
  end if;

  insert into public.orders (
    user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total,
    delivery_latitude, delivery_longitude, delivery_distance_km, created_at, updated_at
  )
  values (
    p_user_id, p_order->>'status', p_order->>'payment_method', p_order->>'delivery_slot',
    (p_order->>'subtotal')::numeric, (p_order->>'delivery_charges')::numeric, (p_order->>'total')::numeric,
    nullif(p_order->>'delivery_latitude', '')::numeric, nullif(p_order->>'delivery_longitude', '')::numeric,
    nullif(p_order->>'delivery_distance_km', '')::numeric, v_now, v_now
  )
  returning id into v_order_id;

  insert into public.order_items
    (order_id, product_id, product_size_id, name, price, image, quantity, pack_size, size_name, color, original_price, sku,
     created_at, updated_at)
  select v_order_id, (item->>'product_id')::integer, nullif(item->>'product_size_id', '')::integer, item->>'name',
         (item->>'price')::numeric, item->>'image', (item->>'quantity')::integer, nullif(item->>'pack_size', '')::integer,
         item->>'size_name', item->>'color', nullif(item->>'original_price', '')::numeric, nullif(item->>'sku', ''),
         v_now, v_now
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as items(item, position)
  order by position;

  -- Take the pieces (tracked stock only).
  update public.products p
  set stock = p.stock - taken.pieces
  from (
    select oi.product_id, sum(oi.quantity * coalesce(oi.pack_size, 1)) as pieces
    from public.order_items oi
    where oi.order_id = v_order_id and oi.product_size_id is null
    group by oi.product_id
  ) taken
  where p.id = taken.product_id and p.track_stock_quantity;

  update public.product_sizes s
  set stock = s.stock - taken.pieces
  from (
    select oi.product_size_id, sum(oi.quantity * coalesce(oi.pack_size, 1)) as pieces
    from public.order_items oi
    where oi.order_id = v_order_id and oi.product_size_id is not null
    group by oi.product_size_id
  ) taken, public.products p
  where s.id = taken.product_size_id and p.id = s.product_id and p.track_stock_quantity;

  if p_address is not null then
    insert into public.shipping_addresses (order_id, name, email, phone, address, city, zip_code, created_at, updated_at)
    values (
      v_order_id, p_address->>'name', p_address->>'email', p_address->>'phone', p_address->>'address',
      p_address->>'city', p_address->>'zip_code', v_now, v_now
    );
  end if;

  for v_item in
    select oi.product_id,
           oi.quantity * coalesce(oi.pack_size, 1) as quantity,
           (oi.price - coalesce(s.purchasing_price, p.purchasing_price, 0) * coalesce(oi.pack_size, 1)) * oi.quantity as amount
    from public.order_items oi
    left join public.products p on p.id = oi.product_id
    left join public.product_sizes s on s.id = oi.product_size_id
    where oi.order_id = v_order_id
    order by oi.id
  loop
    insert into public.revenues (order_id, product_id, quantity, amount, revenue_date, created_at, updated_at)
    values (v_order_id, v_item.product_id, v_item.quantity, v_item.amount, v_now::date, v_now, v_now);
  end loop;

  return jsonb_build_object('order_id', v_order_id);
end
$$;

revoke all on function public.create_order(bigint, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_order(bigint, jsonb, jsonb, jsonb) to service_role;
