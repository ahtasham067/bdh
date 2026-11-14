-- Phase 1 guarantees: nothing in public is reachable through the Data API as anon/authenticated,
-- and the database maintains updated_at.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select ok(
  (select bool_and(has_table_privilege('service_role', format('public.%I', tablename), 'select, insert, update, delete'))
   from pg_tables where schemaname = 'public'),
  'the service role (the backend) can read and write every public table'
);

select ok(
  has_table_privilege('service_role', 'public.products_api', 'select')
  and has_function_privilege('service_role', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.create_order(bigint, jsonb, jsonb, jsonb)', 'execute'),
  'backend views and functions are available to the service role only'
);

select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0,
  'every public table has row level security enabled'
);

select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and grantee in ('anon', 'authenticated')),
  0,
  'anon and authenticated have no table privileges in public'
);

select is(
  (select count(*)::int from information_schema.role_routine_grants
    where routine_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')),
  0,
  'anon, authenticated and PUBLIC cannot execute functions in public'
);

create table public.pgtap_probe (id int);
select is(
  (select count(*)::int from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'pgtap_probe' and grantee in ('anon', 'authenticated')),
  0,
  'tables created later get no anon/authenticated privileges either'
);

set local role anon;
select throws_ok('select * from public.users', '42501', null, 'anon cannot read users');
reset role;

insert into public.categories (name, created_at, updated_at) values ('pgtap category', '2026-01-01', '2026-01-01');
update public.categories set description = 'changed' where name = 'pgtap category';
select ok(
  (select updated_at > '2026-01-02' from public.categories where name = 'pgtap category'),
  'the updated_at trigger records the update time'
);

select * from finish();
rollback;
