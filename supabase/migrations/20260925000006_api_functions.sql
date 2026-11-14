-- Multi-row writes of the Rails controllers as transactional functions, plus the revenue report.
-- Validation happens in the backend before these run; they only apply the side effects Rails
-- performed. Executable by the service role only.

-- OrdersController#create + #create_revenue_records_for. The backend validates first and passes
-- the address only when it is valid (Rails silently skipped an invalid one). Revenue per item is
-- (product selling price, else item price) - (product purchasing price, else 0), times quantity.
-- Rails created the revenue rows after the order was committed, stopping at the first invalid one
-- (a negative amount: a product sold below cost); the order and earlier rows stay, and the request
-- fails. Returns {order_id, revenue_failed}.
create function public.create_order(p_user_id bigint, p_order jsonb, p_items jsonb, p_address jsonb)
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

  insert into public.order_items (order_id, product_id, name, price, image, quantity, created_at, updated_at)
  select v_order_id, (item->>'product_id')::integer, item->>'name', (item->>'price')::numeric, item->>'image',
         (item->>'quantity')::integer, v_now, v_now
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality as items(item, position)
  order by position;

  if p_address is not null then
    insert into public.shipping_addresses (order_id, name, email, phone, address, city, zip_code, created_at, updated_at)
    values (
      v_order_id, p_address->>'name', p_address->>'email', p_address->>'phone', p_address->>'address',
      p_address->>'city', p_address->>'zip_code', v_now, v_now
    );
  end if;

  for v_item in
    select oi.product_id, oi.quantity,
           (coalesce(p.selling_price, oi.price) - coalesce(p.purchasing_price, 0)) * oi.quantity as amount
    from public.order_items oi
    left join public.products p on p.id = oi.product_id
    where oi.order_id = v_order_id
    order by oi.id
  loop
    if v_item.amount < 0 then
      return jsonb_build_object('order_id', v_order_id, 'revenue_failed', true);
    end if;
    insert into public.revenues (order_id, product_id, quantity, amount, revenue_date, created_at, updated_at)
    values (v_order_id, v_item.product_id, v_item.quantity, v_item.amount, v_now::date, v_now, v_now);
  end loop;

  return jsonb_build_object('order_id', v_order_id, 'revenue_failed', false);
end
$$;

-- Product#destroy: sizes are destroyed (each nullifies its order items), then the product.
create function public.delete_product(p_id bigint)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.order_items set product_size_id = null
  where product_size_id in (select id from public.product_sizes where product_id = p_id);
  delete from public.product_sizes where product_id = p_id;
  delete from public.products where id = p_id;
end
$$;

-- ProductSizesController#create side effects: flag the product, make the first active size the default.
create function public.create_product_size(p_product_id bigint, p_size jsonb)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_id bigint;
  v_now timestamp := now() at time zone 'utc';
begin
  insert into public.product_sizes (
    product_id, size_name, size_code, price, selling_price, purchasing_price, stock, sku, status, position, created_at, updated_at
  )
  values (
    p_product_id, p_size->>'size_name', p_size->>'size_code', (p_size->>'price')::numeric,
    (p_size->>'selling_price')::numeric, (p_size->>'purchasing_price')::numeric, (p_size->>'stock')::integer,
    p_size->>'sku', p_size->>'status', (p_size->>'position')::integer, v_now, v_now
  )
  returning id into v_id;

  update public.products set has_sizes = true where id = p_product_id;
  if (select count(*) from public.product_sizes where product_id = p_product_id and status = 'active') = 1 then
    update public.products set default_size_id = v_id where id = p_product_id;
  end if;
  return v_id;
end
$$;

-- ProductSizesController#destroy: the default size cannot go while other sizes are active; afterwards
-- the product loses its sizes flag, or gets the first remaining active size as default.
-- Returns 'blocked' or 'deleted'.
create function public.delete_product_size(p_product_id bigint, p_size_id bigint)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_default bigint;
begin
  select default_size_id into v_default from public.products where id = p_product_id;
  if v_default = p_size_id
     and (select count(*) from public.product_sizes where product_id = p_product_id and status = 'active') > 1 then
    return 'blocked';
  end if;

  update public.order_items set product_size_id = null where product_size_id = p_size_id;
  delete from public.product_sizes where id = p_size_id;

  if not exists (select 1 from public.product_sizes where product_id = p_product_id and status = 'active') then
    update public.products set has_sizes = false, default_size_id = null where id = p_product_id;
  elsif v_default = p_size_id then
    update public.products
    set default_size_id = (
      select id from public.product_sizes
      where product_id = p_product_id and status = 'active'
      order by position, id limit 1
    )
    where id = p_product_id;
  end if;
  return 'deleted';
end
$$;

-- ProductSizesController#reorder: all or nothing; an id outside the product raises no_data_found.
create function public.reorder_product_sizes(p_product_id bigint, p_positions jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_entry record;
begin
  for v_entry in select key, value from jsonb_each_text(p_positions) loop
    update public.product_sizes set position = v_entry.value::integer
    where id = v_entry.key::bigint and product_id = p_product_id;
    if not found then
      raise exception no_data_found using message = format('size %s not found for product %s', v_entry.key, p_product_id);
    end if;
  end loop;
end
$$;

-- RevenuesController#index: amount per month of revenue_date.
create function public.revenue_by_month(p_start date, p_end date)
returns table (month text, total_revenue numeric)
language sql
stable
set search_path = ''
as $$
  select to_char(date_trunc('month', r.revenue_date), 'YYYY-MM'), sum(r.amount)
  from public.revenues r
  where (p_start is null or r.revenue_date >= p_start) and (p_end is null or r.revenue_date <= p_end)
  group by 1
  order by 1
$$;

revoke all on function
  public.create_order(bigint, jsonb, jsonb, jsonb),
  public.delete_product(bigint),
  public.create_product_size(bigint, jsonb),
  public.delete_product_size(bigint, bigint),
  public.reorder_product_sizes(bigint, jsonb),
  public.revenue_by_month(date, date)
from public, anon, authenticated;

grant execute on function
  public.create_order(bigint, jsonb, jsonb, jsonb),
  public.delete_product(bigint),
  public.create_product_size(bigint, jsonb),
  public.delete_product_size(bigint, bigint),
  public.reorder_product_sizes(bigint, jsonb),
  public.revenue_by_month(date, date)
to service_role;
