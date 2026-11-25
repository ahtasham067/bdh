-- The courier rate card (20261125000002_courier_rate_card): the contract's values by default, a card the
-- check refuses when it is malformed, and who may save it (lib/admin-permissions.ts `delivery.update`).
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

select has_column('public', 'store_settings', 'courier_rate_card', 'settings hold the rate card');
select has_column('public', 'store_settings', 'courier_origin_city', 'settings hold the origin city');
select has_column('public', 'store_settings', 'default_weight_grams', 'settings hold the default weight');
select col_default_is('public', 'store_settings', 'courier_origin_city', 'Sahiwal'::character varying, 'the origin city is Sahiwal');
select col_default_is('public', 'store_settings', 'default_weight_grams', '500', 'the default weight is 500 g');

-- The contract's values (Appendix B), as a reset leaves them.
select is(
  (select jsonb_path_query_array(courier_rate_card, '$.express.slabs[*].upToGrams') from public.store_settings where id = 1),
  '[250, 500, 1000]'::jsonb,
  'express slabs: up to 250 g, 500 g and 1 kg'
);
select is(
  (select jsonb_path_query_array(courier_rate_card, '$.express.slabs[*].local') || jsonb_path_query_array(courier_rate_card, '$.express.slabs[*].other')
     from public.store_settings where id = 1),
  '[100, 100, 120, 150, 160, 180]'::jsonb,
  'express prices: 100 / 100 / 120 within the city, 150 / 160 / 180 elsewhere'
);
select is(
  (select courier_rate_card->'express'->>'extraLocal' || '/' || (courier_rate_card->'express'->>'extraOther') from public.store_settings where id = 1),
  '60/100',
  'express: each further kg 60 within the city, 100 elsewhere'
);
select is(
  (select courier_rate_card->'economy'->'slabs'->0->>'upToGrams' || ':' || (courier_rate_card->'economy'->'slabs'->0->>'local') || '+'
          || (courier_rate_card->'economy'->>'extraLocal') from public.store_settings where id = 1),
  '5000:400+80',
  'economy: 400 up to 5 kg, then 80 per kg'
);
select is(
  (select courier_rate_card->'overland'->'slabs'->0->>'upToGrams' || ':' || (courier_rate_card->'overland'->'slabs'->0->>'local') || '+'
          || (courier_rate_card->'overland'->>'extraLocal') from public.store_settings where id = 1),
  '10000:500+50',
  'overland: 500 up to 10 kg, then 50 per kg'
);
select is(
  (select array_agg(distinct (courier_rate_card->code->>'fuelPercent') || '/' || (courier_rate_card->code->>'gstPercent'))
     from public.store_settings, unnest(array['express', 'economy', 'overland']) as code where id = 1),
  array['15/16'],
  'every service: fuel 15%, GST 16%'
);

-- The check.
select throws_ok(
  $$update public.store_settings set courier_rate_card = jsonb_set(courier_rate_card, '{express,slabs,0,local}', '-1') where id = 1$$,
  '23514', null, 'a negative price is refused'
);
select throws_ok(
  $$update public.store_settings set courier_rate_card = jsonb_set(courier_rate_card, '{express,slabs,1,upToGrams}', '200') where id = 1$$,
  '23514', null, 'slabs out of order are refused'
);
select throws_ok(
  $$update public.store_settings set courier_rate_card = jsonb_set(courier_rate_card, '{economy,gstPercent}', '101') where id = 1$$,
  '23514', null, 'a percentage above 100 is refused'
);
select throws_ok(
  $$update public.store_settings set courier_rate_card = jsonb_set(courier_rate_card, '{express,extraLocal}', '60.125') where id = 1$$,
  '23514', null, 'a price with more than 2 decimals is refused'
);
select throws_ok(
  $$update public.store_settings set courier_rate_card = courier_rate_card - 'overland' where id = 1$$,
  '23514', null, 'a card without a service is refused'
);
select throws_ok(
  $$update public.store_settings set courier_rate_card = jsonb_set(courier_rate_card, '{economy,slabs,0,other}', '450') where id = 1$$,
  '23514', null, 'a service priced the same everywhere keeps one price'
);
select throws_ok($$update public.store_settings set default_weight_grams = 0 where id = 1$$, '23514', null, 'a default weight of 0 g is refused');

-- Every writer of the settings row runs as service_role, which can run the check.
set local role service_role;
select lives_ok($$update public.store_settings set minimum_order_amount = minimum_order_amount where id = 1$$, 'service_role still saves the settings');
reset role;

-- Who may save: an active super admin or admin, or a staff account with the Delivery section.
insert into public.admin_users (id, username, email, role, active, permissions) values
  (9861, 'pgtap_rates_admin', 'pgtap-rates-admin@example.com', 'admin', true, null),
  (9862, 'pgtap_rates_stock', 'pgtap-rates-stock@example.com', 'stock_manager', true, null),
  (9863, 'pgtap_rates_staff', 'pgtap-rates-staff@example.com', 'staff', true, array['delivery']),
  (9864, 'pgtap_rates_orders', 'pgtap-rates-orders@example.com', 'staff', true, array['orders']),
  (9865, 'pgtap_rates_off', 'pgtap-rates-off@example.com', 'admin', false, null);

select throws_ok(
  $$select public.save_delivery_charges(9862, (select courier_rate_card from public.store_settings where id = 1), 'Sahiwal', 500, 4000)$$,
  '42501', null, 'a stock manager may not change the rates'
);
select throws_ok(
  $$select public.save_delivery_charges(9864, (select courier_rate_card from public.store_settings where id = 1), 'Sahiwal', 500, 4000)$$,
  '42501', null, 'staff without the Delivery section may not'
);
select throws_ok(
  $$select public.save_delivery_charges(9865, (select courier_rate_card from public.store_settings where id = 1), 'Sahiwal', 500, 4000)$$,
  '42501', null, 'a switched-off admin may not'
);
select lives_ok(
  $$select public.save_delivery_charges(9863, jsonb_set((select courier_rate_card from public.store_settings where id = 1),
      '{express,slabs,2,local}', '130'), ' Lahore ', 750, 5000)$$,
  'staff with the Delivery section save the rates'
);
select is(
  (select (courier_rate_card->'express'->'slabs'->2->>'local') || ' ' || courier_origin_city || ' ' || default_weight_grams || ' ' || free_delivery_threshold
     from public.store_settings where id = 1),
  '130 Lahore 750 5000.00',
  'the card, the origin city (trimmed), the default weight and the free-delivery threshold are saved together'
);

select * from finish();
rollback;
