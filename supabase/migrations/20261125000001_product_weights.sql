-- Product weights (docs/DELIVERY_AND_GUEST_CHECKOUT.md): delivery is charged by the parcel's weight
-- (the courier rate card, 20261125000002), so each way a product is sold carries a weight in grams: the
-- weight of one piece (single pieces and bulk) and, optionally, of one pack (a pack without its own
-- weight weighs its pieces). A product with sizes keeps them per size. Empty means unknown: delivery
-- then counts the admin's default weight, and the admin's product list flags the product.
--
-- Expand only: new nullable columns, the two views made again to carry them (their `p.*` / `s.*` were
-- expanded when they were made; products_api also says whether a weight is missing), and
-- sync_product_sizes / apply_product_import (as in 20261115000002) also saving the weights when the
-- product form or the workbook gives them. The code already live sends no weights, so nothing changes
-- for it.

alter table public.products
  add column weight_grams integer,
  add column pack_weight_grams integer,
  add constraint products_weight_grams_check check (weight_grams is null or weight_grams between 1 and 100000),
  add constraint products_pack_weight_grams_check check (pack_weight_grams is null or pack_weight_grams between 1 and 100000);

alter table public.product_sizes
  add column weight_grams integer,
  add column pack_weight_grams integer,
  add constraint product_sizes_weight_grams_check check (weight_grams is null or weight_grams between 1 and 100000),
  add constraint product_sizes_pack_weight_grams_check check (pack_weight_grams is null or pack_weight_grams between 1 and 100000);

-- The views, as in 20261115000002 (product_sizes_api) and 20261115000009 (products_api), made again so
-- they carry the weights; products_api reads product_sizes_api, so it goes first and comes back last.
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
    b.name as brand_name,
    b.slug as brand_slug,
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
  left join public.brands b on b.id = sz.brand_id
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
  case when pr.sizes_active then size_range.total_stock else pr.stock end as total_stock,
  pr.track_stock_quantity and case when pr.sizes_active then size_range.lowest_stock <= 10 else pr.stock <= 10 end as low_stock,
  lower(pr.name) as name_lower,
  lower(replace(pr.name, ' ', '-')) as name_dashed_lower,
  -- Added here: whether the product's brand is on (null without a brand), and the price its card shows
  -- (lib/client/purchase.ts listingPrice: the cheapest variant, each at its single price, else its
  -- pack price), which the storefront's price filter and price sort use.
  (select b.active from public.brands b where b.id = pr.brand_id) as brand_active,
  case when pr.sizes_active and size_range.min_price is not null then size_range.min_price
       when pr.sell_single is false then pr.pack_effective_price
       else pr.effective_price end as listing_price,
  -- Added in 20261125000001: whether a way the product is sold has no weight, so delivery counts it at
  -- the default weight (store_settings.default_weight_grams): single pieces and bulk need the weight
  -- per piece, a pack its own weight or the weight per piece. Per active size when sizes are on.
  case
    when pr.sizes_active then exists (
      select 1 from public.product_sizes s
      where s.product_id = pr.id and s.status = 'active'
        and ((s.sell_single and s.weight_grams is null)
             or (s.sell_pack and s.weight_grams is null and (s.pack_mode = 'bulk' or s.pack_weight_grams is null))))
    else (pr.sell_single and pr.weight_grams is null)
      or (pr.sell_pack and pr.weight_grams is null and (pr.pack_mode = 'bulk' or pr.pack_weight_grams is null))
  end as weight_missing
from priced pr
left join lateral (
  select min(s.unit_effective_price) as min_price, max(s.unit_effective_price) as max_price,
    sum(s.stock)::integer as total_stock, min(s.stock) as lowest_stock
  from public.product_sizes_api s
  where s.product_id = pr.id and s.status = 'active'
) size_range on true;

revoke all on public.product_sizes_api, public.products_api from anon, authenticated;
grant select on public.product_sizes_api, public.products_api to service_role;

-- sync_product_sizes, as in 20261115000002, also saving a size's weights when the product form sends them.
create or replace function public.sync_product_sizes(p_product_id bigint, p_sizes jsonb)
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

    -- Optional size fields added after the port: set only when the entry gives them.
    if v_entry.e ? 'discount_percent' then
      update public.product_sizes set discount_percent = nullif(v_entry.e->>'discount_percent', '')::numeric where id = v_id;
    end if;
    if v_entry.e ? 'pack_discount_percent' then
      update public.product_sizes set pack_discount_percent = nullif(v_entry.e->>'pack_discount_percent', '')::numeric where id = v_id;
    end if;
    if v_entry.e ? 'pack_mode' then
      update public.product_sizes set pack_mode = coalesce(nullif(v_entry.e->>'pack_mode', ''), pack_mode) where id = v_id;
    end if;
    -- Added in 20261125000001: the size's weights in grams (empty clears them).
    if v_entry.e ? 'weight_grams' then
      update public.product_sizes set weight_grams = nullif(v_entry.e->>'weight_grams', '')::integer where id = v_id;
    end if;
    if v_entry.e ? 'pack_weight_grams' then
      update public.product_sizes set pack_weight_grams = nullif(v_entry.e->>'pack_weight_grams', '')::integer where id = v_id;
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

-- apply_product_import, as in 20261115000002, also setting a product's and a size's weights when the
-- workbook gives them (an empty cell keeps the stored weight).
create or replace function public.apply_product_import(p_changes jsonb)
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

    -- Rate changes frequently: only when the entry gives it (a JSON null keeps the stored value).
    if v_product->'attrs' ? 'rate_changes_frequently' then
      update public.products set
        rate_changes_frequently = coalesce((v_product->'attrs'->>'rate_changes_frequently')::boolean, rate_changes_frequently)
      where id = v_product_id;
    end if;

    -- Optional product fields added after the port: set only when the entry's attrs give them (an
    -- older file, or the code already live, leaves them as they are).
    if v_product->'attrs' ? 'brand_id' then
      update public.products set brand_id = nullif(v_product->'attrs'->>'brand_id', '')::bigint where id = v_product_id;
    end if;
    if v_product->'attrs' ? 'discount_percent' then
      update public.products set discount_percent = nullif(v_product->'attrs'->>'discount_percent', '')::numeric where id = v_product_id;
    end if;
    if v_product->'attrs' ? 'pack_discount_percent' then
      update public.products set pack_discount_percent = nullif(v_product->'attrs'->>'pack_discount_percent', '')::numeric where id = v_product_id;
    end if;
    if v_product->'attrs' ? 'pack_mode' then
      update public.products set pack_mode = coalesce(nullif(v_product->'attrs'->>'pack_mode', ''), pack_mode) where id = v_product_id;
    end if;
    -- Added in 20261125000001: the weights in grams, only when the file has the column and the cell a value.
    if v_product->'attrs' ? 'weight_grams' then
      update public.products set weight_grams = coalesce(nullif(v_product->'attrs'->>'weight_grams', '')::integer, weight_grams) where id = v_product_id;
    end if;
    if v_product->'attrs' ? 'pack_weight_grams' then
      update public.products set pack_weight_grams = coalesce(nullif(v_product->'attrs'->>'pack_weight_grams', '')::integer, pack_weight_grams) where id = v_product_id;
    end if;

    -- A new picture (Image Changed = Yes in the file), uploaded to Cloudinary by the backend first.
    if v_product ? 'image' then
      update public.products set
        image_file_url = v_product->'image'->>'url',
        image_file_public_id = v_product->'image'->>'public_id'
      where id = v_product_id;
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

      -- Optional size fields added after the port: set only when the entry gives them.
      if (v_size->'attrs') ? 'discount_percent' then
        update public.product_sizes set discount_percent = nullif((v_size->'attrs')->>'discount_percent', '')::numeric where id = v_size_id;
      end if;
      if (v_size->'attrs') ? 'pack_discount_percent' then
        update public.product_sizes set pack_discount_percent = nullif((v_size->'attrs')->>'pack_discount_percent', '')::numeric where id = v_size_id;
      end if;
      if (v_size->'attrs') ? 'pack_mode' then
        update public.product_sizes set pack_mode = coalesce(nullif((v_size->'attrs')->>'pack_mode', ''), pack_mode) where id = v_size_id;
      end if;
      if (v_size->'attrs') ? 'weight_grams' then
        update public.product_sizes set weight_grams = coalesce(nullif((v_size->'attrs')->>'weight_grams', '')::integer, weight_grams) where id = v_size_id;
      end if;
      if (v_size->'attrs') ? 'pack_weight_grams' then
        update public.product_sizes set pack_weight_grams = coalesce(nullif((v_size->'attrs')->>'pack_weight_grams', '')::integer, pack_weight_grams) where id = v_size_id;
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
