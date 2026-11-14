-- Sizes as full variants, stock that orders actually take, and the store's delivery setting.
--
-- * Every size can be sold as single pieces and/or in packs, each with its own price and discount,
--   like a product without sizes (20260928000001_product_options). Packs get a discounted price too.
-- * A discounted price of 0 (or none) means "no discount". It used to count as one, so a product
--   saved with an empty discount field was sold for 0.
-- * Stock counts physical pieces. Orders lock and take the pieces they need (a pack takes
--   pack_size of them), per size for products with sizes; products that don't track stock are never
--   limited. Order items record the size, pack and color bought.
-- * store_settings holds the free-delivery threshold the admin edits.

-- Sizes: single / pack selling per size -----------------------------------------------------------

alter table public.product_sizes
  add column sell_single boolean not null default true,
  add column sell_pack boolean not null default false,
  add column pack_size integer,
  add column pack_price numeric(10, 2),
  add column pack_discounted_price numeric(10, 2),
  add constraint product_sizes_sold_somehow check (sell_single or sell_pack),
  add constraint product_sizes_pack_complete check (not sell_pack or coalesce(pack_size >= 2 and pack_price > 0, false)),
  add constraint product_sizes_stock_not_negative check (stock >= 0);

alter table public.products
  add column pack_discounted_price numeric(10, 2);

alter table public.order_items
  add column color text;

-- Settings --------------------------------------------------------------------------------------

create table public.store_settings (
  id smallint primary key default 1 check (id = 1),
  free_delivery_threshold numeric(10, 2) not null default 4000 check (free_delivery_threshold >= 0),
  updated_at timestamp without time zone not null default (now() at time zone 'utc')
);
alter table public.store_settings enable row level security;
insert into public.store_settings (id) values (1);

-- Pricing views ---------------------------------------------------------------------------------

drop view public.products_api;
drop view public.product_sizes_api;

-- ProductSize pricing: single and pack prices with their own discounts (0 = none). The unit_*
-- columns price the size's own unit, a piece or (for a size sold only in packs) a pack: what a
-- product with sizes is listed and sorted at.
create view public.product_sizes_api with (security_invoker = true) as
with priced as (
  select
    s.*,
    coalesce(nullif(s.discounted_price, 0), s.selling_price) as effective_price,
    coalesce(nullif(s.discounted_price, 0) < s.selling_price, false) as has_discount,
    coalesce(nullif(s.pack_discounted_price, 0), s.pack_price) as pack_effective_price,
    coalesce(nullif(s.pack_discounted_price, 0) < s.pack_price, false) as pack_has_discount
  from public.product_sizes s
),
unit as (
  select
    priced.*,
    case when sell_single then effective_price else pack_effective_price end as unit_effective_price,
    case when sell_single then selling_price else pack_price end as unit_price,
    case when sell_single then has_discount else pack_has_discount end as unit_has_discount
  from priced
)
select
  unit.*,
  case when has_discount and selling_price <> 0
       then round((selling_price - effective_price) / selling_price * 100, 1) end as discount_percentage,
  case when has_discount then selling_price - effective_price end as savings_amount
from unit;

-- Product pricing: a product "has sizes" only with the flag set and at least one active size; its
-- default size (any status) then drives the price. A discounted price of 0 is no discount.
-- in_stock: something can be bought (a single piece, or a whole pack), or stock isn't tracked.
create view public.products_api with (security_invoker = true) as
with sized as (
  select
    p.*,
    p.has_sizes and exists (
      select 1 from public.product_sizes s where s.product_id = p.id and s.status = 'active'
    ) as sizes_active
  from public.products p
),
priced as (
  select
    sz.*,
    c.name as category_name,
    coalesce(c.original_id, c.id) as category_ref,
    case when sz.sizes_active and ds.id is not null then ds.unit_effective_price
         else coalesce(nullif(sz.discounted_price, 0), sz.selling_price) end as effective_price,
    case when sz.sizes_active and ds.id is not null then ds.unit_price
         else sz.selling_price end as original_price,
    case when sz.sizes_active and ds.id is not null then ds.unit_has_discount
         else coalesce(nullif(sz.discounted_price, 0) < sz.selling_price, false) end as has_discount,
    coalesce(nullif(sz.pack_discounted_price, 0), sz.pack_price) as pack_effective_price,
    coalesce(nullif(sz.pack_discounted_price, 0) < sz.pack_price, false) as pack_has_discount
  from sized sz
  left join public.categories c on c.id = sz.category_id
  left join public.product_sizes_api ds on ds.id = sz.default_size_id
)
select
  pr.*,
  case when pr.has_discount and pr.original_price <> 0
       then round((pr.original_price - pr.effective_price) / pr.original_price * 100, 1) end as discount_percentage,
  case when pr.has_discount then pr.original_price - pr.effective_price end as savings_amount,
  size_range.min_price,
  size_range.max_price,
  case
    when pr.sizes_active then exists (
      select 1 from public.product_sizes s
      where s.product_id = pr.id and s.status = 'active'
        and (not pr.track_stock_quantity or (s.sell_single and s.stock > 0) or (s.sell_pack and s.stock >= s.pack_size)))
    when pr.track_stock_quantity then (pr.sell_single and pr.stock > 0) or (pr.sell_pack and pr.stock >= pr.pack_size)
    else true
  end as in_stock,
  -- For the admin products list: the pieces in stock (a product with sizes: its active sizes'), and
  -- whether any of it runs low (10 pieces or fewer), for products that track stock.
  case when pr.sizes_active then size_range.total_stock else pr.stock end as total_stock,
  pr.track_stock_quantity and case when pr.sizes_active then size_range.lowest_stock <= 10 else pr.stock <= 10 end as low_stock,
  lower(pr.name) as name_lower,
  lower(replace(pr.name, ' ', '-')) as name_dashed_lower
from priced pr
left join lateral (
  select min(s.unit_effective_price) as min_price, max(s.unit_effective_price) as max_price,
    sum(s.stock)::integer as total_stock, min(s.stock) as lowest_stock
  from public.product_sizes_api s
  where s.product_id = pr.id and s.status = 'active'
) size_range on true;

revoke all on public.product_sizes_api, public.products_api from anon, authenticated;

-- Orders --------------------------------------------------------------------------------------------

-- Places an order whose items the backend has already priced (lib/server/backend/pricing.ts). Each
-- item: product_id, product_size_id, name, price (per unit: a piece or a whole pack), image,
-- quantity, pack_size, size_name, color. Stock is checked again here, under row locks, for the
-- pieces every stock pool (a product, or one of its sizes) needs, then taken. When another order
-- took the pieces first, nothing is written and the pools short of stock are returned.
-- Revenue per item: (price - cost of its pieces) x quantity; a loss is recorded as such.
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
      select p.stock, p.track_stock_quantity into v_stock, v_tracked
      from public.products p where p.id = v_pool.product_id for update;
    else
      select s.stock, p.track_stock_quantity into v_stock, v_tracked
      from public.product_sizes s join public.products p on p.id = s.product_id
      where s.id = v_pool.size_id for update of s;
    end if;
    continue when not found;
    if v_tracked and v_stock < v_pool.pieces then
      v_short := v_short || jsonb_build_object('product_id', v_pool.product_id, 'size_id', v_pool.size_id, 'available', v_stock);
    end if;
  end loop;
  if jsonb_array_length(v_short) > 0 then
    return jsonb_build_object('stock_errors', v_short);
  end if;

  insert into public.orders (user_id, status, payment_method, delivery_slot, subtotal, delivery_charges, total, created_at, updated_at)
  values (
    p_user_id, p_order->>'status', p_order->>'payment_method', p_order->>'delivery_slot',
    (p_order->>'subtotal')::numeric, (p_order->>'delivery_charges')::numeric, (p_order->>'total')::numeric, v_now, v_now
  )
  returning id into v_order_id;

  insert into public.order_items
    (order_id, product_id, product_size_id, name, price, image, quantity, pack_size, size_name, color, created_at, updated_at)
  select v_order_id, (item->>'product_id')::integer, nullif(item->>'product_size_id', '')::integer, item->>'name',
         (item->>'price')::numeric, item->>'image', (item->>'quantity')::integer, nullif(item->>'pack_size', '')::integer,
         item->>'size_name', item->>'color', v_now, v_now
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

-- Sizes ---------------------------------------------------------------------------------------------

-- Replaces a product's sizes with the given list (the admin product form), in one transaction: sizes
-- left out are deleted (their order items keep the name but lose the link), the others updated or
-- created in list order. The size marked is_default (else the first active one) becomes the default.
create function public.sync_product_sizes(p_product_id bigint, p_sizes jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'utc';
  v_entry record;
  v_id bigint;
  v_ids bigint[] := '{}';
  v_default bigint;
begin
  -- Sizes no longer listed go, like delete_product_size.
  update public.order_items set product_size_id = null
  where product_size_id in (
    select id from public.product_sizes
    where product_id = p_product_id
      and id not in (select (e->>'id')::bigint from jsonb_array_elements(p_sizes) e where e->>'id' is not null)
  );
  update public.products set default_size_id = null where id = p_product_id
    and default_size_id not in (select (e->>'id')::bigint from jsonb_array_elements(p_sizes) e where e->>'id' is not null);
  delete from public.product_sizes
  where product_id = p_product_id
    and id not in (select (e->>'id')::bigint from jsonb_array_elements(p_sizes) e where e->>'id' is not null);

  for v_entry in
    select (e->>'id')::bigint as id, e, ordinality::integer as position
    from jsonb_array_elements(p_sizes) with ordinality as entries(e, ordinality)
  loop
    if v_entry.id is not null then
      update public.product_sizes set
        size_name = v_entry.e->>'size_name',
        size_code = v_entry.e->>'size_code',
        sku = nullif(v_entry.e->>'sku', ''),
        status = v_entry.e->>'status',
        stock = (v_entry.e->>'stock')::integer,
        price = coalesce((v_entry.e->>'selling_price')::numeric, 0),
        selling_price = (v_entry.e->>'selling_price')::numeric,
        discounted_price = nullif(v_entry.e->>'discounted_price', '')::numeric,
        purchasing_price = nullif(v_entry.e->>'purchasing_price', '')::numeric,
        sell_single = (v_entry.e->>'sell_single')::boolean,
        sell_pack = (v_entry.e->>'sell_pack')::boolean,
        pack_size = nullif(v_entry.e->>'pack_size', '')::integer,
        pack_price = nullif(v_entry.e->>'pack_price', '')::numeric,
        pack_discounted_price = nullif(v_entry.e->>'pack_discounted_price', '')::numeric,
        position = v_entry.position,
        updated_at = v_now
      where id = v_entry.id and product_id = p_product_id
      returning id into v_id;
      if v_id is null then
        raise exception 'size % does not belong to product %', v_entry.id, p_product_id using errcode = 'no_data_found';
      end if;
    else
      insert into public.product_sizes (
        product_id, size_name, size_code, sku, status, stock, price, selling_price, discounted_price, purchasing_price,
        sell_single, sell_pack, pack_size, pack_price, pack_discounted_price, position, created_at, updated_at
      ) values (
        p_product_id, v_entry.e->>'size_name', v_entry.e->>'size_code', nullif(v_entry.e->>'sku', ''), v_entry.e->>'status',
        (v_entry.e->>'stock')::integer, coalesce((v_entry.e->>'selling_price')::numeric, 0), (v_entry.e->>'selling_price')::numeric,
        nullif(v_entry.e->>'discounted_price', '')::numeric, nullif(v_entry.e->>'purchasing_price', '')::numeric,
        (v_entry.e->>'sell_single')::boolean, (v_entry.e->>'sell_pack')::boolean, nullif(v_entry.e->>'pack_size', '')::integer,
        nullif(v_entry.e->>'pack_price', '')::numeric, nullif(v_entry.e->>'pack_discounted_price', '')::numeric,
        v_entry.position, v_now, v_now
      ) returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
    if (v_entry.e->>'is_default')::boolean then v_default := v_id; end if;
    v_id := null;
  end loop;

  if v_default is null then
    select id into v_default from public.product_sizes
    where product_id = p_product_id and status = 'active' order by position, id limit 1;
  end if;
  if v_default is null then
    select id into v_default from public.product_sizes where product_id = p_product_id order by position, id limit 1;
  end if;
  update public.products
  set has_sizes = cardinality(v_ids) > 0, default_size_id = v_default, updated_at = v_now
  where id = p_product_id;

  return jsonb_build_object('size_ids', to_jsonb(v_ids), 'default_size_id', v_default);
end
$$;

-- Import ----------------------------------------------------------------------------------------------

-- Applies a product import the backend has validated in full (lib/server/backend/imports.ts): every
-- product create or update and every size create or update, or nothing. Each entry:
-- { id (null to create), attrs: {...every product column set...}, sizes: [{ id (null to create), attrs }],
--   default_size_id | default_size_index }.
create function public.apply_product_import(p_changes jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'utc';
  v_product jsonb;
  v_size jsonb;
  v_product_id bigint;
  v_size_id bigint;
  v_created integer := 0;
  v_updated integer := 0;
  v_default bigint;
  v_index integer;
begin
  for v_product in select * from jsonb_array_elements(p_changes) loop
    if v_product->>'id' is null then
      insert into public.products (
        name, slug, category_id, description, status, featured, track_stock_quantity, colors, purchasing_price,
        selling_price, discounted_price, stock, sell_single, sell_pack, pack_size, pack_price, pack_discounted_price,
        has_sizes, created_at, updated_at
      )
      select a.name, a.slug, a.category_id, a.description, a.status, a.featured, a.track_stock_quantity, a.colors,
             a.purchasing_price, a.selling_price, a.discounted_price, a.stock, a.sell_single, a.sell_pack, a.pack_size,
             a.pack_price, a.pack_discounted_price, false, v_now, v_now
      from jsonb_to_record(v_product->'attrs') as a(
        name text, slug text, category_id bigint, description text, status text, featured boolean,
        track_stock_quantity boolean, colors jsonb, purchasing_price numeric, selling_price numeric,
        discounted_price numeric, stock integer, sell_single boolean, sell_pack boolean, pack_size integer,
        pack_price numeric, pack_discounted_price numeric)
      returning id into v_product_id;
      v_created := v_created + 1;
    else
      v_product_id := (v_product->>'id')::bigint;
      update public.products p set
        name = a.name, category_id = a.category_id, description = a.description, status = a.status,
        featured = a.featured, track_stock_quantity = a.track_stock_quantity, colors = a.colors,
        purchasing_price = a.purchasing_price, selling_price = a.selling_price, discounted_price = a.discounted_price,
        stock = a.stock, sell_single = a.sell_single, sell_pack = a.sell_pack, pack_size = a.pack_size,
        pack_price = a.pack_price, pack_discounted_price = a.pack_discounted_price, updated_at = v_now
      from jsonb_to_record(v_product->'attrs') as a(
        name text, category_id bigint, description text, status text, featured boolean,
        track_stock_quantity boolean, colors jsonb, purchasing_price numeric, selling_price numeric,
        discounted_price numeric, stock integer, sell_single boolean, sell_pack boolean, pack_size integer,
        pack_price numeric, pack_discounted_price numeric)
      where p.id = v_product_id;
      if not found then
        raise exception 'product % not found', v_product_id using errcode = 'no_data_found';
      end if;
      v_updated := v_updated + 1;
    end if;

    v_index := 0;
    v_default := nullif(v_product->>'default_size_id', '')::bigint;
    for v_size in select * from jsonb_array_elements(coalesce(v_product->'sizes', '[]'::jsonb)) loop
      if v_size->>'id' is null then
        insert into public.product_sizes (
          product_id, size_name, size_code, sku, status, stock, price, selling_price, discounted_price, purchasing_price,
          sell_single, sell_pack, pack_size, pack_price, pack_discounted_price, position, created_at, updated_at
        )
        select v_product_id, a.size_name, a.size_code, a.sku, a.status, a.stock, coalesce(a.selling_price, 0), a.selling_price,
               a.discounted_price, a.purchasing_price, a.sell_single, a.sell_pack, a.pack_size, a.pack_price,
               a.pack_discounted_price,
               coalesce((select max(position) from public.product_sizes where product_id = v_product_id), 0) + 1, v_now, v_now
        from jsonb_to_record(v_size->'attrs') as a(
          size_name text, size_code text, sku text, status text, stock integer, selling_price numeric,
          discounted_price numeric, purchasing_price numeric, sell_single boolean, sell_pack boolean,
          pack_size integer, pack_price numeric, pack_discounted_price numeric)
        returning id into v_size_id;
      else
        v_size_id := (v_size->>'id')::bigint;
        update public.product_sizes s set
          size_name = a.size_name, size_code = a.size_code, sku = a.sku, status = a.status, stock = a.stock,
          price = coalesce(a.selling_price, s.price), selling_price = a.selling_price, discounted_price = a.discounted_price,
          purchasing_price = a.purchasing_price, sell_single = a.sell_single, sell_pack = a.sell_pack,
          pack_size = a.pack_size, pack_price = a.pack_price, pack_discounted_price = a.pack_discounted_price,
          updated_at = v_now
        from jsonb_to_record(v_size->'attrs') as a(
          size_name text, size_code text, sku text, status text, stock integer, selling_price numeric,
          discounted_price numeric, purchasing_price numeric, sell_single boolean, sell_pack boolean,
          pack_size integer, pack_price numeric, pack_discounted_price numeric)
        where s.id = v_size_id and s.product_id = v_product_id;
        if not found then
          raise exception 'size % not found for product %', v_size_id, v_product_id using errcode = 'no_data_found';
        end if;
      end if;
      if (v_size->>'is_default')::boolean then v_default := v_size_id; end if;
      v_index := v_index + 1;
    end loop;

    if v_index > 0 or exists (select 1 from public.product_sizes where product_id = v_product_id) then
      update public.products p set
        has_sizes = true,
        default_size_id = coalesce(
          v_default,
          (select default_size_id from public.products where id = v_product_id),
          (select id from public.product_sizes where product_id = v_product_id and status = 'active' order by position, id limit 1)
        )
      where p.id = v_product_id;
    end if;
  end loop;

  return jsonb_build_object('created', v_created, 'updated', v_updated);
end
$$;

revoke all on function public.sync_product_sizes(bigint, jsonb), public.apply_product_import(jsonb) from public, anon, authenticated;
grant execute on function public.sync_product_sizes(bigint, jsonb), public.apply_product_import(jsonb) to service_role;
