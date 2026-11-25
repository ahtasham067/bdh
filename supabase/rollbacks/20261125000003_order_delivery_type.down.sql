-- Rollback of 20261125000003_order_delivery_type.sql, run by hand only if delivery types must be taken out,
-- and only once the code that writes them is gone. create_order and the delivered-order guard go back to
-- 20261117000002 / 20261123000001; the orders' type, service, weight, quote and charge source are lost
-- (pickup orders then read as deliveries), and saved addresses lose their city.
--
-- shipping_addresses.address stays nullable: pickup orders hold no address, so NOT NULL can come back
-- only after every such row has one (select count(*) from public.shipping_addresses where address is null).
begin;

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
    delivery_charge_pending, delivery_distance_source, created_at, updated_at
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

create or replace function public.orders_delivered_final() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if row(new.status, new.payment_method, new.delivery_slot, new.subtotal, new.delivery_charges, new.rounding_adjustment, new.total,
         new.delivery_charge_pending, new.delivery_option, new.delivery_latitude, new.delivery_longitude, new.delivery_distance_km,
         new.delivery_distance_source)
     is distinct from
     row(old.status, old.payment_method, old.delivery_slot, old.subtotal, old.delivery_charges, old.rounding_adjustment, old.total,
         old.delivery_charge_pending, old.delivery_option, old.delivery_latitude, old.delivery_longitude, old.delivery_distance_km,
         old.delivery_distance_source) then
    raise exception 'This order is delivered, so it can''t be changed.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  return new;
end;
$$;

revoke all on function public.orders_delivered_final() from public, anon, authenticated;

alter table public.user_addresses
  drop constraint user_addresses_city_check,
  drop column city;

drop index if exists public.index_orders_delivery_type_pickup;

alter table public.orders
  drop constraint orders_delivery_charge_source_check,
  drop constraint orders_delivery_charge_calculated_check,
  drop constraint orders_delivery_quote_check,
  drop constraint orders_delivery_weight_grams_check,
  drop constraint orders_delivery_service_check,
  drop constraint orders_delivery_type_check,
  drop column delivery_charge_source,
  drop column delivery_charge_calculated,
  drop column delivery_quote,
  drop column delivery_weight_grams,
  drop column delivery_service,
  drop column delivery_type;

commit;
