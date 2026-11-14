-- Minimum order amount (lib/minimum-order.ts): an online order (a customer's or a guest's) needs at
-- least this much in items, after discounts and before delivery. 0 means no minimum, which is how
-- every store starts; the admin sets it in Settings. Expand only: code already live never reads it.

alter table public.store_settings
  add column minimum_order_amount numeric(10, 2) not null default 0,
  add constraint store_settings_minimum_order_amount_check check (minimum_order_amount >= 0);
