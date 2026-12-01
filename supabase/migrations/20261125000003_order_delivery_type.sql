-- Delivery or pickup, priced from the courier rate card (20261125000002; docs/DELIVERY_AND_GUEST_CHECKOUT.md).
-- An order now says how it reaches the customer: 'delivery' (by courier, to the city and address given)
-- or 'pickup' (collected from Outlet 1, no charge). A delivery order keeps what its charge came from, so
-- later rate changes never alter it: the service chosen (the cheapest), the parcel's weight, and a
-- snapshot of the quote (the city, local or not, every service's base, fuel, GST and total, the rate
-- card used). Staff may keep the calculated charge or set their own: `delivery_charge_calculated` keeps
-- the calculated amount, `delivery_charge_source` says which one the order charges ('calculated' or
-- 'manual'), and the existing delivery_charge_set_by / _set_at say who set it and when.
--
-- A pickup order's shipping address holds the customer's name, phone and email without an address, so
-- `address` may now be null. Saved addresses gain their city.
--
-- Expand only: new nullable columns, a dropped NOT NULL, create_order (as in 20261117000002, every key the
-- code already live sends kept) also storing the new ones, and the delivered-order guard (as in
-- 20261123000001) also freezing them. Orders placed before this release keep nulls: they read as before.

alter table public.orders
  add column delivery_type character varying,
  add column delivery_service character varying,
  add column delivery_weight_grams integer,
  add column delivery_quote jsonb,
  add column delivery_charge_calculated numeric(10, 2),
  add column delivery_charge_source character varying,
  add constraint orders_delivery_type_check check (delivery_type is null or delivery_type in ('delivery', 'pickup')),
  add constraint orders_delivery_service_check
    check (delivery_service is null or delivery_service in ('express', 'economy', 'overland')),
  add constraint orders_delivery_weight_grams_check check (delivery_weight_grams is null or delivery_weight_grams > 0),
  add constraint orders_delivery_quote_check check (delivery_quote is null or jsonb_typeof(delivery_quote) = 'object'),
  add constraint orders_delivery_charge_calculated_check check (delivery_charge_calculated is null or delivery_charge_calculated >= 0),
  add constraint orders_delivery_charge_source_check
    check (delivery_charge_source is null or delivery_charge_source in ('calculated', 'manual'));

create index index_orders_delivery_type_pickup on public.orders (created_at) where delivery_type = 'pickup';

alter table public.shipping_addresses alter column address drop not null;

alter table public.user_addresses
  add column city character varying(100),
  add constraint user_addresses_city_check check (city is null or char_length(btrim(city)) between 1 and 100);

-- create_order, as in 20261117000002, also storing the delivery type, the service, the weight, the quote,
-- the calculated charge and where the charge came from; a charge staff set while taking a phone order also
-- records who set it.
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
  -- A guest order (no user) carries the hash of its confirmation link's token and its own address.
  if p_user_id is null and (p_address is null or nullif(p_order->>'guest_token_hash', '') is null) then
    raise exception 'a guest order needs its shipping address and token hash' using errcode = 'check_violation';
  end if;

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
    user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, rounding_adjustment, total,
    delivery_latitude, delivery_longitude, delivery_distance_km, guest_token_hash, instructions,
    delivery_option, delivery_zone, delivery_place, payment_status, payment_expires_at,
    delivery_charge_pending, delivery_distance_source,
    delivery_type, delivery_service, delivery_weight_grams, delivery_quote, delivery_charge_calculated, delivery_charge_source,
    delivery_charge_set_by, delivery_charge_set_at,
    created_at, updated_at
  )
  values (
    p_user_id, p_order->>'status', p_order->>'payment_method', p_order->>'delivery_slot',
    (p_order->>'subtotal')::numeric, (p_order->>'delivery_charges')::numeric,
    coalesce(nullif(p_order->>'rounding_adjustment', '')::numeric, 0), (p_order->>'total')::numeric,
    nullif(p_order->>'delivery_latitude', '')::numeric, nullif(p_order->>'delivery_longitude', '')::numeric,
    nullif(p_order->>'delivery_distance_km', '')::numeric, case when p_user_id is null then p_order->>'guest_token_hash' end,
    nullif(btrim(p_order->>'instructions'), ''),
    nullif(p_order->>'delivery_option', ''), nullif(p_order->>'delivery_zone', ''), nullif(btrim(p_order->>'delivery_place'), ''),
    nullif(p_order->>'payment_status', ''), nullif(p_order->>'payment_expires_at', '')::timestamp,
    coalesce((p_order->>'delivery_charge_pending')::boolean, false), nullif(p_order->>'delivery_distance_source', ''),
    nullif(p_order->>'delivery_type', ''), nullif(p_order->>'delivery_service', ''),
    nullif(p_order->>'delivery_weight_grams', '')::integer,
    case when jsonb_typeof(p_order->'delivery_quote') = 'object' then p_order->'delivery_quote' end,
    nullif(p_order->>'delivery_charge_calculated', '')::numeric, nullif(p_order->>'delivery_charge_source', ''),
    nullif(p_order->>'delivery_charge_set_by', '')::bigint,
    case when nullif(p_order->>'delivery_charge_set_by', '') is not null then v_now end,
    v_now, v_now
  )
  returning id into v_order_id;

  insert into public.order_items
    (order_id, product_id, product_size_id, name, price, image, quantity, pack_size, size_name, color, original_price, sku,
     extra_discount_type, extra_discount_value, extra_discount_amount, created_at, updated_at)
  select v_order_id, (item->>'product_id')::integer, nullif(item->>'product_size_id', '')::integer, item->>'name',
         (item->>'price')::numeric, item->>'image', (item->>'quantity')::integer, nullif(item->>'pack_size', '')::integer,
         item->>'size_name', item->>'color', nullif(item->>'original_price', '')::numeric, nullif(item->>'sku', ''),
         nullif(item->>'extra_discount_type', ''), nullif(item->>'extra_discount_value', '')::numeric,
         nullif(item->>'extra_discount_amount', '')::numeric, v_now, v_now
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

-- The delivered-order guard, as in 20261123000001, also freezing the delivery type, service, weight, quote
-- and the charge's calculated amount and source.
create or replace function public.orders_delivered_final() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if row(new.status, new.payment_method, new.delivery_slot, new.subtotal, new.delivery_charges, new.rounding_adjustment, new.total,
         new.delivery_charge_pending, new.delivery_option, new.delivery_latitude, new.delivery_longitude, new.delivery_distance_km,
         new.delivery_distance_source, new.delivery_type, new.delivery_service, new.delivery_weight_grams, new.delivery_quote,
         new.delivery_charge_calculated, new.delivery_charge_source)
     is distinct from
     row(old.status, old.payment_method, old.delivery_slot, old.subtotal, old.delivery_charges, old.rounding_adjustment, old.total,
         old.delivery_charge_pending, old.delivery_option, old.delivery_latitude, old.delivery_longitude, old.delivery_distance_km,
         old.delivery_distance_source, old.delivery_type, old.delivery_service, old.delivery_weight_grams, old.delivery_quote,
         old.delivery_charge_calculated, old.delivery_charge_source) then
    raise exception 'This order is delivered, so it can''t be changed.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  return new;
end;
$$;

revoke all on function public.orders_delivered_final() from public, anon, authenticated;
