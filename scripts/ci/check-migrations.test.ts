import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { blankNonCode, checkMigrationChanges, destructiveStatements, parseLabels, parseNameStatus } from './check-migrations.ts';

const BASE = ['20260925000001_rails_baseline.sql', '20261115000008_order_rounding.sql'];
const NEW = 'supabase/migrations/20261201000001_change.sql';
const messages = (sql: string) => destructiveStatements('m.sql', sql).map((finding) => finding.message);
const check = (sql: string, file = NEW, status = 'A') =>
  checkMigrationChanges({ changes: [{ status, path: file }], baseFiles: BASE, readFile: () => sql }).map((finding) => finding.message);

describe('destructive statements', () => {
  test('safe, backward-compatible changes pass', () => {
    const sql = `
      alter table public.brands add column logo_url text;
      create table public.banners (id bigint primary key, title text not null);
      alter table public.banners enable row level security;
      create index banners_title on public.banners (title);
      alter table public.orders alter column instructions drop not null;
      alter table public.orders alter column status drop default;
      alter table public.orders drop constraint if exists orders_old_check;
      alter table public.orders rename constraint a_check to b_check;
      delete from public.rate_limits where expires_at < now();
      update public.products set featured = false where featured is null;
      drop index if exists products_old_idx;
      drop trigger if exists x on public.products;
    `;
    assert.deepEqual(messages(sql), []);
  });

  test('DROP TABLE, DROP COLUMN, TRUNCATE, DELETE without WHERE and renames are found, with their lines', () => {
    const sql = [
      'create table t (id int);', // 1
      'drop table public.legacy;', // 2
      'alter table public.products drop column legacy_price;', // 3
      'alter table public.products drop old_flag;', // 4
      'truncate public.revenues;', // 5
      'delete from public.orders;', // 6
      'alter table public.products rename column name to title;', // 7
      'alter table public.brands rename to labels;', // 8
    ].join('\n');
    assert.deepEqual(
      destructiveStatements('m.sql', sql).map((finding) => finding.line),
      [2, 3, 4, 5, 6, 7, 8],
    );
    assert.match(messages('truncate table "Orders";')[0], /TRUNCATE/);
    assert.match(messages('alter table x drop column if exists y;')[0], /DROP COLUMN/);
    assert.match(messages('DELETE FROM public.carts RETURNING id;')[0], /DELETE without WHERE/);
  });

  test('a column dropped next to a constraint in one ALTER TABLE is still found', () => {
    assert.match(messages('alter table x drop constraint c, drop column y;')[0], /DROP COLUMN/);
  });

  test('comments and strings are not statements', () => {
    const sql = `
      -- drop table public.orders;
      /* truncate public.revenues; /* nested */ delete from public.orders; */
      comment on table public.brands is 'drop table brands; delete from x';
      insert into public.notes (text) values ('it''s fine; truncate t');
    `;
    assert.deepEqual(messages(sql), []);
  });

  test('blanking keeps offsets and lines', () => {
    const sql = "select 1; -- note\nselect 'a;b';";
    const blanked = blankNonCode(sql);
    assert.equal(blanked.length, sql.length);
    assert.equal(blanked.split('\n').length, 2);
  });

  test('statements inside a function body are checked too', () => {
    assert.match(messages('create function f() returns void language sql as $$ delete from public.orders $$;')[0], /DELETE without WHERE/);
  });
});

describe('migration changes', () => {
  test('a new, later, well-named, safe migration passes', () => {
    assert.deepEqual(check('alter table public.brands add column logo_url text;'), []);
  });

  test('editing, deleting or renaming an applied migration is refused', () => {
    assert.deepEqual(check('', 'supabase/migrations/20261115000008_order_rounding.sql', 'M'), [
      'an applied migration was edited: write a new migration instead',
    ]);
    assert.match(check('', 'supabase/migrations/20261115000008_order_rounding.sql', 'D')[0], /deleted/);
    const renamed = checkMigrationChanges({
      changes: [
        { status: 'R100', from: 'supabase/migrations/20261115000008_order_rounding.sql', path: 'supabase/migrations/20261115000009_order_rounding.sql' },
      ],
      baseFiles: BASE,
      readFile: () => '',
    });
    assert.match(renamed[0].message, /renamed/);
  });

  test('a bad name, a taken timestamp or an older timestamp is refused', () => {
    assert.match(check('select 1;', 'supabase/migrations/add_logo.sql')[0], /14-digit timestamp/);
    assert.match(check('select 1;', 'supabase/migrations/20261115000008_again.sql')[0], /already used/);
    assert.match(check('select 1;', 'supabase/migrations/20261001000001_late.sql')[0], /sorts before 20261115000008/);
  });

  test('destructive SQL in a new migration is reported with the file', () => {
    const findings = checkMigrationChanges({ changes: [{ status: 'A', path: NEW }], baseFiles: BASE, readFile: () => 'select 1;\ndrop table public.brands;' });
    assert.deepEqual(findings, [{ file: NEW, line: 2, message: 'DROP TABLE removes a table the live app may still use' }]);
  });

  test('git name-status and labels are read', () => {
    assert.deepEqual(parseNameStatus('A\tsupabase/migrations/a.sql\nR100\tsupabase/migrations/b.sql\tsupabase/migrations/c.sql\n'), [
      { status: 'A', path: 'supabase/migrations/a.sql' },
      { status: 'R100', from: 'supabase/migrations/b.sql', path: 'supabase/migrations/c.sql' },
    ]);
    assert.deepEqual(parseLabels('bug, allow-destructive-migration\nci'), ['bug', 'allow-destructive-migration', 'ci']);
    assert.deepEqual(parseLabels(undefined), []);
  });
});
