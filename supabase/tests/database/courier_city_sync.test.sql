-- Leopards' city list (20261201000001_courier_city_sync): replace_courier_cities swaps a courier's saved
-- cities for its new list in one go and never empties or guts it; record_courier_city_sync_failure keeps
-- the list and notes why a refresh failed; both server-only. The test makes its own rows inside this
-- transaction (the seed has no cities), and the rollback at the end removes them. A local database may
-- already hold Leopards' real list (Store -> Delivery charges -> Update Leopards cities): the checks
-- below hold either way.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

select has_table('public', 'courier_city_syncs', 'the refresh record exists');
select ok((select relrowsecurity from pg_class where oid = 'public.courier_city_syncs'::regclass), 'it has row level security');
select ok(not has_table_privilege('anon', 'public.courier_city_syncs', 'select'), 'anon reads nothing');
select ok(not has_table_privilege('authenticated', 'public.courier_city_syncs', 'select'), 'authenticated reads nothing');
select ok(not has_function_privilege('anon', 'public.replace_courier_cities(character varying, jsonb)', 'execute'), 'anon cannot replace the list');
select ok(not has_function_privilege('authenticated', 'public.record_courier_city_sync_failure(character varying, text)', 'execute'), 'authenticated cannot record a failure');
select ok(has_function_privilege('service_role', 'public.replace_courier_cities(character varying, jsonb)', 'execute'), 'the server replaces the list');

select is(
  (select count(*)::int from public.courier_cities c where not exists (select 1 from public.courier_city_syncs s where s.provider = c.provider and s.synced_at is not null)),
  0,
  'no cities without a refresh from their courier: they come only from the courier'
);
select is((select count(*)::int from public.courier_city_syncs where provider = 'mock'), 0, 'and no refresh of this test''s courier yet');

set local role service_role;
-- This test's own list of 6 cities (ids and names are only test values).
select is(
  public.replace_courier_cities('mock', '[
    {"id": "1", "name": "Alpha", "allowAsOrigin": true, "allowAsDestination": true},
    {"id": "2", "name": "Bravo"}, {"id": "3", "name": "Charlie"}, {"id": "4", "name": "Delta"},
    {"id": "5", "name": "Echo"}, {"id": "6", "name": "Foxtrot"}
  ]'),
  6,
  'the first list is saved whole'
);

-- A broken answer changes nothing.
select throws_ok($$select public.replace_courier_cities('mock', '[]')$$, '22023', 'empty_city_list', 'an empty list is refused');
select throws_ok($$select public.replace_courier_cities('mock', '{"id": "1"}')$$, '22023', 'empty_city_list', 'an answer that is not a list is refused');
select throws_ok(
  $$select public.replace_courier_cities('mock', '[{"id": "1"}, {"name": "No id"}, "Alpha", {"id": "", "name": "Blank"}]')$$,
  '22023', 'empty_city_list', 'a list without one usable city is refused'
);
select throws_ok(
  $$select public.replace_courier_cities('mock', '[{"id": "1", "name": "Alpha"}, {"id": "2", "name": "Bravo"}]')$$,
  '22023', 'city_list_shrank', 'fewer than half the saved cities is refused'
);
select throws_ok($$select public.replace_courier_cities('dhl', '[{"id": "1", "name": "Alpha"}]')$$, '22023', 'unknown courier', 'only a known courier');
select is((select count(*)::int from public.courier_cities where provider = 'mock'), 6, 'after every refusal the 6 cities are still there');

-- A good answer replaces the list: renamed, re-flagged, gone, duplicated, unusable entries.
select is(
  public.replace_courier_cities('mock', '[
    {"id": "1", "name": "ALPHA", "allowAsOrigin": true, "allowAsDestination": true, "shipmentTypes": ["overnight"]},
    {"id": "2", "name": " Bravo ", "allowAsOrigin": "yes", "allowAsDestination": false},
    {"id": "2", "name": "Bravo again"},
    {"id": "3", "name": "Charlie"},
    {"id": "10", "name": "Golf", "shipmentTypes": "overnight"},
    {"id": "11", "name": "Hotel"},
    {"name": "No id"}
  ]'),
  5,
  'five usable cities are saved'
);
select is((select count(*)::int from public.courier_cities where provider = 'mock'), 5, 'the cities no longer listed are gone');
select is((select name from public.courier_cities where provider = 'mock' and city_id = '1'), 'ALPHA', 'a city takes the courier''s new name');
select is((select shipment_types from public.courier_cities where provider = 'mock' and city_id = '1'), '["overnight"]'::jsonb, 'and its shipment types');
select is((select name from public.courier_cities where provider = 'mock' and city_id = '2'), 'Bravo', 'a city listed twice keeps its first entry, trimmed');
select is(
  (select row(allow_as_origin, allow_as_destination)::text from public.courier_cities where provider = 'mock' and city_id = '2'),
  row(null::boolean, false)::text,
  'a flag of the wrong type is unknown, a false one is kept'
);
select is((select shipment_types from public.courier_cities where provider = 'mock' and city_id = '10'), null, 'shipment types that are not a list are unknown');
select is(
  (select row(city_count, error is null, synced_at is not null)::text from public.courier_city_syncs where provider = 'mock'),
  row(5, true, true)::text,
  'the refresh is recorded with its count'
);

-- A failure is noted; the list and its last good refresh stay.
select lives_ok($$select public.record_courier_city_sync_failure('mock', 'Leopards didn''t answer in time.')$$, 'a failure is recorded');
select is(
  (select row(error, city_count)::text from public.courier_city_syncs where provider = 'mock'),
  row('Leopards didn''t answer in time.', 5)::text,
  'with its reason, keeping the last good count'
);
select is((select count(*)::int from public.courier_cities where provider = 'mock'), 5, 'and the saved cities');

-- Each courier has its own list. Leopards starts from none here (a synced local list is back after the rollback).
delete from public.courier_cities where provider = 'leopards';
select is(public.replace_courier_cities('leopards', '[{"id": "475", "name": "Alpha"}]'), 1, 'another courier''s first list saves');
reset role;

select * from finish();
rollback;
