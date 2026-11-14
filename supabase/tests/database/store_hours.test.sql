-- The opening hours the admin sets (20261115000001_store_hours).
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

-- The row as a fresh database (or a reset) has it: the column default, whatever was saved before.
delete from public.store_settings;
insert into public.store_settings (id) values (1);

select is(jsonb_array_length((select store_hours from public.store_settings where id = 1)), 7, 'seven days by default');
select is(
  (select store_hours -> 5 -> 'ranges' from public.store_settings where id = 1),
  '[{"open": "08:00", "close": "11:00"}, {"open": "15:00", "close": "21:00"}]'::jsonb,
  'Friday has its break, as the site showed before'
);
select is(
  (select store_hours -> 0 -> 'ranges' from public.store_settings where id = 1),
  '[{"open": "08:00", "close": "21:00"}]'::jsonb,
  'Sunday is open 8 to 9'
);

select throws_ok($$ update public.store_settings set store_hours = '{}'::jsonb where id = 1 $$, '23514', null, 'the hours are a list');
select throws_ok($$ update public.store_settings set store_hours = '[{"day": 0, "ranges": []}]'::jsonb where id = 1 $$, '23514', null, 'of all seven days');

select * from finish();
rollback;
