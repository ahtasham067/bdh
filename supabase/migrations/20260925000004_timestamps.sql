-- Rails maintains created_at/updated_at itself; once writes come from the new backend the database
-- does it. Values stay UTC in `timestamp without time zone` columns, as Rails stores them.

create function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now() at time zone 'utc';
  return new;
end
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'categories', 'products', 'product_sizes', 'users', 'admin_users',
    'orders', 'order_items', 'shipping_addresses', 'revenues'
  ] loop
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format(
      'alter table public.%I alter column created_at set default (now() at time zone ''utc''), '
      'alter column updated_at set default (now() at time zone ''utc'')', t);
  end loop;
end
$$;
