-- "Rate changes frequently": a product whose price moves often, ticked in the admin product form or
-- set by the product workbook's "Rate Changes Frequently" column. The Import / Export page downloads
-- the marked products as the Frequently Changing Rates List. It never changes a price by itself.
-- Every existing product starts unmarked; the code already live doesn't read the column, so this is
-- backward compatible.

alter table public.products add column rate_changes_frequently boolean not null default false;

-- products_api, as in 20261012000001: its `p.*` was expanded when the view was made, so it is made
-- again to carry the new column.
drop view public.products_api;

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

revoke all on public.products_api from anon, authenticated;
grant select on public.products_api to service_role;

-- apply_product_import, as in 20261018000001, plus the flag: an entry whose attrs carry
-- `rate_changes_frequently` sets it; one without the key (the code already live, or an older file)
-- leaves it as it is, and a new product starts unmarked.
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

revoke all on function public.apply_product_import(jsonb) from public, anon, authenticated;
grant execute on function public.apply_product_import(jsonb) to service_role;
