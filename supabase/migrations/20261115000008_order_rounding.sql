-- Only a bill's final total is rounded (lib/bill.ts): items, discounts and delivery are worked out to
-- the paisa, the total is rounded to the nearest whole rupee (.50 up), and the difference is stored as
-- the order's rounding adjustment, so subtotal + delivery_charges + rounding_adjustment = total and
-- reports and refunds can tell the rounding from the goods. It is never more than half a rupee.
--
-- Expand only: the column defaults to 0 (every order so far was in whole rupees), and create_order takes
-- it when given, so the code already live (which never sends it) keeps working.

alter table public.orders
  add column rounding_adjustment numeric(10, 2) not null default 0,
  add constraint orders_rounding_adjustment_check check (rounding_adjustment > -0.5 and rounding_adjustment <= 0.5);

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
    delivery_option, delivery_zone, delivery_place, created_at, updated_at
  )
  values (
    p_user_id, p_order->>'status', p_order->>'payment_method', p_order->>'delivery_slot',
    (p_order->>'subtotal')::numeric, (p_order->>'delivery_charges')::numeric,
    coalesce(nullif(p_order->>'rounding_adjustment', '')::numeric, 0), (p_order->>'total')::numeric,
    nullif(p_order->>'delivery_latitude', '')::numeric, nullif(p_order->>'delivery_longitude', '')::numeric,
    nullif(p_order->>'delivery_distance_km', '')::numeric, case when p_user_id is null then p_order->>'guest_token_hash' end,
    nullif(btrim(p_order->>'instructions'), ''),
    nullif(p_order->>'delivery_option', ''), nullif(p_order->>'delivery_zone', ''), nullif(btrim(p_order->>'delivery_place'), ''),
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
