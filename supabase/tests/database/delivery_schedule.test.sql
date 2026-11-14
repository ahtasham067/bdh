-- The delivery schedule the admin sets (20261019000001_delivery_schedule).
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- The row as a fresh database (or a reset) has it: the column defaults, whatever was saved before.
delete from public.store_settings;
insert into public.store_settings (id) values (1);

select is(
  (select delivery_slots from public.store_settings where id = 1),
  '[{"start": "11:00", "end": "12:00", "enabled": true}, {"start": "15:00", "end": "16:00", "enabled": true}]'::jsonb,
  'the slots default to the two the shop had'
);
select is((select delivery_lead_minutes from public.store_settings where id = 1), 60, 'ordered at least an hour before, as before');
select is((select closed_weekdays from public.store_settings where id = 1), '[]'::jsonb, 'no weekly days off');
select is((select closure_dates from public.store_settings where id = 1), '[]'::jsonb, 'no single days off');

select throws_ok($$ update public.store_settings set delivery_slots = '{}'::jsonb where id = 1 $$, '23514', null, 'the slots are a list');
select throws_ok($$ update public.store_settings set delivery_lead_minutes = 1441 where id = 1 $$, '23514', null, 'the cutoff is at most a day');
select throws_ok($$ update public.store_settings set closure_dates = '"2026-10-19"'::jsonb where id = 1 $$, '23514', null, 'the dates are a list');
select throws_ok($$ update public.store_settings set weekly_closure_message = repeat('x', 201) where id = 1 $$, '23514', null, 'the weekly message is short');

select * from finish();
rollback;
