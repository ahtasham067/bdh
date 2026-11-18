-- Staff accounts and the last super admin (20261117000001_staff_accounts).
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

select has_column('public', 'admin_users', 'permissions', 'admin accounts have sections');
select has_column('public', 'admin_users', 'active', 'and can be switched off');
select col_default_is('public', 'admin_users', 'active', 'true', 'accounts start switched on');

select lives_ok(
  $$ insert into public.admin_users (id, username, email, role, permissions, name)
     values (9001, 'teststaff', 'teststaff@example.com', 'staff', array['orders', 'delivery'], 'Test Staff') $$,
  'a staff account with sections'
);
select throws_ok(
  $$ insert into public.admin_users (id, username, email, role) values (9002, 'nosections', 'nosections@example.com', 'staff') $$,
  '23514', null, 'a staff account needs sections'
);
select throws_ok(
  $$ insert into public.admin_users (id, username, email, role, permissions)
     values (9003, 'emptysections', 'emptysections@example.com', 'staff', '{}') $$,
  '23514', null, 'at least one'
);
select throws_ok(
  $$ insert into public.admin_users (id, username, email, role, permissions)
     values (9004, 'badsection', 'badsection@example.com', 'staff', array['orders', 'everything']) $$,
  '23514', null, 'only known sections'
);
select throws_ok(
  $$ insert into public.admin_users (id, username, email, role) values (9005, 'boss', 'boss@example.com', 'owner') $$,
  '23514', null, 'only known roles'
);

-- The seed has one super admin: it can't be deleted, demoted or switched off.
select is((select count(*)::int from public.admin_users where role = 'super_admin' and active), 1, 'one active super admin in the seed');
select throws_ok(
  $$ delete from public.admin_users where role = 'super_admin' $$,
  'P0001', 'last_super_admin', 'the last super admin is not deleted'
);
select throws_ok(
  $$ update public.admin_users set role = 'admin' where role = 'super_admin' $$,
  'P0001', 'last_super_admin', 'nor made an admin'
);
select throws_ok(
  $$ update public.admin_users set active = false where role = 'super_admin' $$,
  'P0001', 'last_super_admin', 'nor switched off'
);

-- With a second one, either can go.
insert into public.admin_users (id, username, email, role) values (9006, 'secondowner', 'secondowner@example.com', 'super_admin');
select lives_ok(
  $$ update public.admin_users set active = false where id = 9006 $$,
  'one of two super admins can be switched off'
);
select throws_ok(
  $$ update public.admin_users set active = false where role = 'super_admin' and id <> 9006 $$,
  'P0001', 'last_super_admin', 'but not the other one too'
);

select * from finish();
rollback;
