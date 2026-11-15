-- Percentage discounts to the paisa (20261115000003 rounded them to whole rupees): 5% off ₨8 is ₨7.60,
-- no longer ₨8, so a small percentage is never refused for not lowering a whole rupee. Only a bill's
-- final total is rounded to whole rupees (lib/bill.ts, orders.rounding_adjustment in 20261115000008).
-- lib/discount.ts works the price out the same way on every save.

create or replace function public.apply_discount_percent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.discount_percent is not null and new.selling_price is not null and (
    tg_op = 'INSERT'
    or new.discount_percent is distinct from old.discount_percent
    or (new.selling_price is distinct from old.selling_price and new.discounted_price is not distinct from old.discounted_price)
  ) then
    new.discounted_price := round(new.selling_price * (100 - new.discount_percent) / 100, 2);
  end if;
  if new.pack_discount_percent is not null and new.pack_price is not null and (
    tg_op = 'INSERT'
    or new.pack_discount_percent is distinct from old.pack_discount_percent
    or (new.pack_price is distinct from old.pack_price and new.pack_discounted_price is not distinct from old.pack_discounted_price)
  ) then
    new.pack_discounted_price := round(new.pack_price * (100 - new.pack_discount_percent) / 100, 2);
  end if;
  return new;
end
$$;

revoke all on function public.apply_discount_percent() from public, anon, authenticated;

-- The discounts already given as a percentage, worked out again to the paisa (10% off ₨95: ₨85.50,
-- was ₨86). Carts holding the old price see the usual "price has changed" note once.
update public.products
set discounted_price = round(selling_price * (100 - discount_percent) / 100, 2)
where discount_percent is not null and selling_price is not null
  and discounted_price is distinct from round(selling_price * (100 - discount_percent) / 100, 2);

update public.products
set pack_discounted_price = round(pack_price * (100 - pack_discount_percent) / 100, 2)
where pack_discount_percent is not null and pack_price is not null
  and pack_discounted_price is distinct from round(pack_price * (100 - pack_discount_percent) / 100, 2);

update public.product_sizes
set discounted_price = round(selling_price * (100 - discount_percent) / 100, 2)
where discount_percent is not null and selling_price is not null
  and discounted_price is distinct from round(selling_price * (100 - discount_percent) / 100, 2);

update public.product_sizes
set pack_discounted_price = round(pack_price * (100 - pack_discount_percent) / 100, 2)
where pack_discount_percent is not null and pack_price is not null
  and pack_discounted_price is distinct from round(pack_price * (100 - pack_discount_percent) / 100, 2);
