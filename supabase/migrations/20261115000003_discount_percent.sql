-- Discounts given as a percentage (the columns came in 20261115000002): while a product's (or size's)
-- discount_percent is set, its discounted_price is the selling price less that percentage, in whole
-- rupees; likewise pack_discount_percent and pack_discounted_price. The backend works the price out on
-- every save (lib/discount.ts); this trigger keeps it right when only the price changes (an older
-- endpoint, a script), and when the percentage changes.
--
-- A discounted price written in the same update as an unchanged percentage is the caller's (the form
-- switching to a fixed discounted price clears the percentage right after): it is kept.

create function public.apply_discount_percent()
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
    new.discounted_price := round(new.selling_price * (100 - new.discount_percent) / 100, 0);
  end if;
  if new.pack_discount_percent is not null and new.pack_price is not null and (
    tg_op = 'INSERT'
    or new.pack_discount_percent is distinct from old.pack_discount_percent
    or (new.pack_price is distinct from old.pack_price and new.pack_discounted_price is not distinct from old.pack_discounted_price)
  ) then
    new.pack_discounted_price := round(new.pack_price * (100 - new.pack_discount_percent) / 100, 0);
  end if;
  return new;
end
$$;

revoke all on function public.apply_discount_percent() from public, anon, authenticated;

create trigger products_apply_discount_percent
  before insert or update on public.products
  for each row execute function public.apply_discount_percent();

create trigger product_sizes_apply_discount_percent
  before insert or update on public.product_sizes
  for each row execute function public.apply_discount_percent();
