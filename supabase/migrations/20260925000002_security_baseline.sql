-- Lock down the Data API (plan section 6). The browser never talks to Supabase: the app reaches it
-- only from the server with the service role (which bypasses RLS), and Rails connects as the table
-- owner (which RLS does not apply to). So every table gets RLS with no policies, and the anon and
-- authenticated roles get no privileges in the public schema.

do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end
$$;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from public, anon, authenticated;

-- The service role is the new backend's only way in. Supabase no longer grants it data privileges
-- on tables created by migrations, so grant them explicitly.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public grant usage, select on sequences to service_role;
