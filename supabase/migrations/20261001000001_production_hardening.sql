-- Production launch hardening.
-- * rate_limits: counters the serverless backend shares for brute-force and abuse protection
--   (logins, password resets, the contact form, orders), behind rate_limit_hit / _blocked / _clear.
-- * admin_users.role: super_admin added (the Super Admin sees and restores deleted records); the
--   roles are now constrained.
-- * Soft delete: products and categories are archived (deleted_at, deleted_by), never removed, so
--   orders keep their history. The pricing views, and with them every product the shop, the cart
--   and the admin's normal pages see, leave archived products out; create_order refuses them.
--   Category names are unique among live categories only.

-- Rate limits --------------------------------------------------------------------------------------

create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  hits integer not null
);
alter table public.rate_limits enable row level security;
create index index_rate_limits_on_window_start on public.rate_limits (window_start);

-- Counts a hit on p_key in a fixed window of p_window_seconds; true while the window's hits are
-- within p_limit. Windows older than a day are pruned now and then.
create function public.rate_limit_hit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_expired timestamptz := v_now - make_interval(secs => p_window_seconds);
  v_hits integer;
begin
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, v_now, 1)
  on conflict (key) do update
    set window_start = case when r.window_start <= v_expired then v_now else r.window_start end,
        hits = case when r.window_start <= v_expired then 1 else r.hits + 1 end
  returning hits into v_hits;
  if random() < 0.01 then
    delete from public.rate_limits where window_start < v_now - interval '1 day';
  end if;
  return v_hits <= p_limit;
end
$$;

-- Whether p_key has used up p_limit hits in its current window (without counting one).
create function public.rate_limit_blocked(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select r.hits >= p_limit from public.rate_limits r
     where r.key = p_key and r.window_start > clock_timestamp() - make_interval(secs => p_window_seconds)),
    false
  );
$$;

-- Forgets p_key (a successful login clears its failed attempts).
create function public.rate_limit_clear(p_key text)
returns void
language sql
set search_path = ''
as $$
  delete from public.rate_limits where key = p_key;
$$;

-- Admin roles --------------------------------------------------------------------------------------

alter table public.admin_users
  add constraint admin_users_role_check check (role in ('super_admin', 'admin', 'stock_manager'));

-- Soft delete --------------------------------------------------------------------------------------

alter table public.products
  add column deleted_at timestamp without time zone,
  add column deleted_by bigint references public.admin_users (id) on delete set null;
alter table public.categories
  add column deleted_at timestamp without time zone,
  add column deleted_by bigint references public.admin_users (id) on delete set null;

-- The Super Admin's lists of archived records.
create index index_products_on_deleted_at on public.products (deleted_at) where deleted_at is not null;
create index index_categories_on_deleted_at on public.categories (deleted_at) where deleted_at is not null;

-- An archived category's name can be used again.
drop index public.index_categories_on_name;
create unique index index_categories_on_name on public.categories (name) where deleted_at is null;

-- Pricing views, as in 20260930000001, without archived products (and their sizes).
drop view public.products_api;
drop view public.product_sizes_api;

create view public.product_sizes_api with (security_invoker = true) as
with priced as (
  select
    s.*,
    coalesce(nullif(s.discounted_price, 0), s.selling_price) as effective_price,
    coalesce(nullif(s.discounted_price, 0) < s.selling_price, false) as has_discount,
    coalesce(nullif(s.pack_discounted_price, 0), s.pack_price) as pack_effective_price,
    coalesce(nullif(s.pack_discounted_price, 0) < s.pack_price, false) as pack_has_discount
  from public.product_sizes s
  where exists (select 1 from public.products p where p.id = s.product_id and p.deleted_at is null)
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

create view public.products_api with (security_invoker = true) as
with sized as (
  select
    p.*,
    p.has_sizes and exists (
      select 1 from public.product_sizes s where s.product_id = p.id and s.status = 'active'
    ) as sizes_active
  from public.products p
  where p.deleted_at is null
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
grant select on public.product_sizes_api, public.products_api to service_role;

-- Archiving replaces deleting (the backend sets deleted_at / deleted_by).
drop function public.delete_product(bigint);

-- create_order, as in 20260930000001, also refusing archived products: an archived product (or a
-- size of one) is short of everything, whether it tracks stock or not.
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

-- Grants: the backend (service_role) only, like every function in public.
revoke all on function
  public.rate_limit_hit(text, integer, integer),
  public.rate_limit_blocked(text, integer, integer),
  public.rate_limit_clear(text),
  public.create_order(bigint, jsonb, jsonb, jsonb)
from public, anon, authenticated;
grant execute on function
  public.rate_limit_hit(text, integer, integer),
  public.rate_limit_blocked(text, integer, integer),
  public.rate_limit_clear(text),
  public.create_order(bigint, jsonb, jsonb, jsonb)
to service_role;
