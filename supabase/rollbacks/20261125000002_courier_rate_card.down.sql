-- Rollback of 20261125000002_courier_rate_card.sql, run by hand only if the rate card must be taken out,
-- and only once the code that reads it is gone. The card, the origin city and the default weight are lost
-- (export them first: select courier_rate_card, courier_origin_city, default_weight_grams from store_settings).
begin;

drop function if exists public.save_delivery_charges(bigint, jsonb, text, integer, numeric);
drop function if exists public.admin_can_manage_delivery(bigint);

alter table public.store_settings
  drop constraint store_settings_default_weight_grams_check,
  drop constraint store_settings_courier_origin_city_check,
  drop constraint store_settings_courier_rate_card_check,
  drop column default_weight_grams,
  drop column courier_origin_city,
  drop column courier_rate_card;

drop function if exists public.courier_rate_card_valid(jsonb);

commit;
