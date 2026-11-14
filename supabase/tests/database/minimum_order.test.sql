-- Minimum order amount (20261010000001_minimum_order): on the settings row, 0 (no minimum) by
-- default, never negative.
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

select has_column('public', 'store_settings', 'minimum_order_amount', 'settings hold the minimum order amount');
select col_not_null('public', 'store_settings', 'minimum_order_amount', 'the minimum is never null');
select col_default_is('public', 'store_settings', 'minimum_order_amount', '0', 'no minimum by default');

select throws_ok(
  $$ update public.store_settings set minimum_order_amount = -1 where id = 1 $$,
  '23514',
  null,
  'a negative minimum is refused'
);
select lives_ok(
  $$ update public.store_settings set minimum_order_amount = 1000 where id = 1 $$,
  'a minimum can be set'
);

select * from finish();
rollback;
