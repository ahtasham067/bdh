-- Sub-users: the super admin creates staff accounts and ticks the admin sections each may use
-- (lib/admin-permissions.ts). A new role `staff` takes its rights from `permissions` alone; the three
-- original roles keep theirs. An account can be switched off (`active`): its tokens stop working at
-- once (auth.ts loads the row on every request) and it can't log in. The shop can never be left
-- without an active super admin (trigger below).
--
-- Expand only: new nullable columns or columns with defaults, a wider role check, new checks that every
-- existing row passes, and a trigger. The code already live reads none of the new columns.

alter table public.admin_users
  add column name varchar(100),
  add column active boolean not null default true,
  add column permissions text[],
  add column created_by bigint references public.admin_users (id) on delete set null,
  add column disabled_at timestamp without time zone;

alter table public.admin_users drop constraint admin_users_role_check;
alter table public.admin_users add constraint admin_users_role_check
  check (role in ('super_admin', 'admin', 'stock_manager', 'staff'));

alter table public.admin_users add constraint admin_users_permissions_check
  check (permissions <@ array['products', 'orders', 'manual_orders', 'discounts', 'delivery', 'catalog', 'settings']::text[]);
alter table public.admin_users add constraint admin_users_staff_permissions_check
  check (role <> 'staff' or coalesce(cardinality(permissions), 0) > 0);
alter table public.admin_users add constraint admin_users_name_check
  check (name is null or char_length(btrim(name)) between 1 and 100);

-- At least one active super admin, whatever deletes, demotes or switches them off. The lock makes two
-- such changes at the same time wait for each other, so they can't both pass.
create or replace function public.protect_last_super_admin() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role = 'super_admin' and old.active
     and (tg_op = 'DELETE' or new.role <> 'super_admin' or not new.active) then
    perform pg_advisory_xact_lock(hashtext('public.admin_users.last_super_admin'));
    if not exists (
      select 1 from public.admin_users where role = 'super_admin' and active and id <> old.id
    ) then
      raise exception 'last_super_admin' using errcode = 'P0001',
        detail = 'The shop needs at least one active super admin.';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.protect_last_super_admin() from public, anon, authenticated;

create trigger admin_users_protect_last_super_admin
  before update of role, active or delete on public.admin_users
  for each row execute function public.protect_last_super_admin();

-- Rollback (by hand, only once no code reads these columns and no staff account remains):
--   drop trigger admin_users_protect_last_super_admin on public.admin_users;
--   drop function public.protect_last_super_admin();
--   alter table public.admin_users drop constraint admin_users_name_check,
--     drop constraint admin_users_staff_permissions_check, drop constraint admin_users_permissions_check,
--     drop constraint admin_users_role_check;
--   alter table public.admin_users add constraint admin_users_role_check
--     check (role in ('super_admin', 'admin', 'stock_manager'));
--   alter table public.admin_users drop column disabled_at, drop column created_by,
--     drop column permissions, drop column active, drop column name;
