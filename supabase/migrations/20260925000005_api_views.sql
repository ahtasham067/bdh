-- Read models for the new backend. They reproduce the Rails model methods (plan Appendix A §6-7) in
-- exact numeric arithmetic; serializers only format the results. security_invoker keeps the
-- tables' RLS in force, so only the service role can read them.

-- ProductSize#effective_price / has_discount? / discount_percentage / savings_amount.
create view public.product_sizes_api with (security_invoker = true) as
with priced as (
  select
    s.*,
    coalesce(s.discounted_price, s.selling_price) as effective_price,
    coalesce(s.discounted_price < s.selling_price, false) as has_discount
  from public.product_sizes s
)
select
  priced.*,
  case when has_discount and selling_price <> 0
       then round((selling_price - effective_price) / selling_price * 100, 1) end as discount_percentage,
  case when has_discount then selling_price - effective_price end as savings_amount
from priced;

-- Product pricing: a product "has sizes" only with the flag set and at least one active size; its
-- default size (any status) then drives the price. discounted_price 0 counts as a discount.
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
    case when sz.sizes_active and ds.id is not null then ds.effective_price
         else coalesce(sz.discounted_price, sz.selling_price) end as effective_price,
    case when sz.sizes_active and ds.id is not null then ds.selling_price
         else sz.selling_price end as original_price,
    case when sz.sizes_active and ds.id is not null then ds.has_discount
         else coalesce(sz.discounted_price < sz.selling_price, false) end as has_discount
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
      select 1 from public.product_sizes s where s.product_id = pr.id and s.status = 'active' and s.stock > 0)
    when pr.track_stock_quantity then pr.stock > 0
    else true
  end as in_stock,
  lower(pr.name) as name_lower,
  lower(replace(pr.name, ' ', '-')) as name_dashed_lower
from priced pr
left join lateral (
  select min(s.effective_price) as min_price, max(s.effective_price) as max_price
  from public.product_sizes_api s
  where s.product_id = pr.id and s.status = 'active'
) size_range on true;

revoke all on public.product_sizes_api, public.products_api from anon, authenticated;
