-- Whether a product with colors shows the note that its colors may vary slightly from the photos
-- ("Show color variation disclaimer" in the admin product form). Products that have colors today show
-- it, so they keep it; new products start without it. The code already live doesn't read the column,
-- so this is backward compatible.

alter table public.products add column color_disclaimer boolean not null default false;

update public.products set color_disclaimer = true where jsonb_array_length(colors) > 0;

-- products_api, as in 20261001000001: its `p.*` was expanded when the view was made, so it is made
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
