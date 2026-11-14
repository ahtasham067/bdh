-- Orders of packs (20260928000001_product_options): an order item bought as a pack records how many
-- pieces the pack holds, and its revenue is the pack's margin. Before, a pack was counted like one
-- piece: (selling price - purchasing price) x quantity. Items without a pack are unchanged.
--
-- A margin below zero (a product or pack sold below cost) is now recorded as the loss it is. Rails
-- stopped at that item and answered 422 although the order was saved (D-14), so the customer saw an
-- error for an order that went through, and could place it twice.

alter table public.order_items
  add column pack_size integer,
  add constraint order_items_pack_size_check check (pack_size is null or pack_size >= 2);

create or replace function public.create_order(p_user_id bigint, p_order jsonb, p_items jsonb, p_address jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_order_id bigint;
  v_now timestamp := now() at time zone 'utc';
  v_item record;
begin
  insert into public.orders (user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, created_at, updated_at)
  values (
    p_user_id, p_order->>'status', p_order->>'payment_method', p_order->>'delivery_slot',
    (p_order->>'subtotal')::numeric, (p_order->>'delivery_charges')::numeric, (p_order->>'total')::numeric, v_now, v_now
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, product_id, name, price, image, quantity, pack_size, created_at, updated_at)
  select v_order_id, (item->>'product_id')::integer, item->>'name', (item->>'price')::numeric, item->>'image',
         (item->>'quantity')::integer, (item->>'pack_size')::integer, v_now, v_now
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as items(item, position)
  order by position;

  if p_address is not null then
    insert into public.shipping_addresses (order_id, name, email, phone, address, city, zip_code, created_at, updated_at)
    values (
      v_order_id, p_address->>'name', p_address->>'email', p_address->>'phone', p_address->>'address',
      p_address->>'city', p_address->>'zip_code', v_now, v_now
    );
  end if;

  -- A pack's margin is its price less the cost of its pieces; revenue rows count pieces.
  for v_item in
    select oi.product_id,
           oi.quantity * coalesce(oi.pack_size, 1) as quantity,
           case
             when oi.pack_size is null then (coalesce(p.selling_price, oi.price) - coalesce(p.purchasing_price, 0)) * oi.quantity
             else (coalesce(p.pack_price, oi.price) - coalesce(p.purchasing_price, 0) * oi.pack_size) * oi.quantity
           end as amount
    from public.order_items oi
    left join public.products p on p.id = oi.product_id
    where oi.order_id = v_order_id
    order by oi.id
  loop
    insert into public.revenues (order_id, product_id, quantity, amount, revenue_date, created_at, updated_at)
    values (v_order_id, v_item.product_id, v_item.quantity, v_item.amount, v_now::date, v_now, v_now);
  end loop;

  return jsonb_build_object('order_id', v_order_id);
end
$$;
