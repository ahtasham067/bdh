-- Rollback of 20261201000001_courier_city_sync.sql, run by hand only once the code that reads it is gone
-- (the city list itself, courier_cities, stays). The record of the last refresh and its failure is lost.
begin;

drop function if exists public.record_courier_city_sync_failure(character varying, text);
drop function if exists public.replace_courier_cities(character varying, jsonb);
drop function if exists public.courier_city_rows(jsonb);
drop table if exists public.courier_city_syncs;

commit;
