-- Delivered is final (the mobile app's contract, milestone M0b): once an order is delivered, its business
-- columns never change again. The backend refuses such a change first (controllers/orders.ts `update`,
-- 422 with the same message); this trigger is the guard for every other writer.
--
-- Frozen on a delivered order: the status, the payment method, the delivery time, the amounts (subtotal,
-- delivery charge, rounding, total), whether the delivery charge is still to be set, and the delivery
-- option, pin and distance the charge came from. Still writable: updated_at, the WhatsApp columns
-- (delivery reports, resends), the instructions, the payment status, and the columns foreign keys set
-- to null (user_id, delivery_charge_set_by). The courier sync writes only public.shipments.
--
-- Expand only: a new function and trigger. The live code never changes a delivered order's business
-- columns except through PUT /orders/:id, which this release refuses as well.

create or replace function public.orders_delivered_final() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if row(new.status, new.payment_method, new.delivery_slot, new.subtotal, new.delivery_charges, new.rounding_adjustment, new.total,
         new.delivery_charge_pending, new.delivery_option, new.delivery_latitude, new.delivery_longitude, new.delivery_distance_km,
         new.delivery_distance_source)
     is distinct from
     row(old.status, old.payment_method, old.delivery_slot, old.subtotal, old.delivery_charges, old.rounding_adjustment, old.total,
         old.delivery_charge_pending, old.delivery_option, old.delivery_latitude, old.delivery_longitude, old.delivery_distance_km,
         old.delivery_distance_source) then
    raise exception 'This order is delivered, so it can''t be changed.' using errcode = 'object_not_in_prerequisite_state';
  end if;
  return new;
end;
$$;

revoke all on function public.orders_delivered_final() from public, anon, authenticated;

create trigger orders_delivered_final
  before update on public.orders
  for each row
  when (lower(btrim(old.status)) = 'delivered')
  execute function public.orders_delivered_final();

-- Rollback (by hand, only if delivered orders must be editable again):
--   drop trigger orders_delivered_final on public.orders;
--   drop function public.orders_delivered_final();
