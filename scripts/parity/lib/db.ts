import { readFileSync } from 'node:fs';
import path from 'node:path';
import { seedAccounts } from '../../dev/seed.ts';
import { FIXTURES_DIR, SEED_FILE, supabaseStack } from '../config.ts';
import { run } from './exec.ts';
import type { FixtureMeta } from './types.ts';

export function psql(url: string, sql: string): string {
  return run('psql', [url, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
}

export function queryJson<T = Record<string, unknown>>(sql: string, url = supabaseStack().DB_URL): T[] {
  const output = psql(url, `select coalesce(json_agg(t), '[]'::json) from (${sql}) t`).trim();
  return JSON.parse(output) as T[];
}

export function readFixtureMeta(): FixtureMeta {
  return JSON.parse(readFileSync(path.join(FIXTURES_DIR, 'meta.json'), 'utf8')) as FixtureMeta;
}

/**
 * Back to the seed data: every public table is truncated (ids restart) and supabase/seed.sql loaded
 * again, then the seeded accounts get fresh Supabase Auth logins, as `npm run db:reset` would.
 */
export async function resetData(): Promise<void> {
  const { DB_URL, API_URL, SECRET_KEY } = supabaseStack();
  const tables = psql(DB_URL, `select string_agg(format('%I.%I', schemaname, tablename), ', ') from pg_tables where schemaname = 'public'`).trim();
  psql(DB_URL, `truncate table ${tables} restart identity cascade`);
  run('psql', [DB_URL, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-f', SEED_FILE]);
  await seedAccounts({ url: API_URL, secretKey: SECRET_KEY, reset: true });
}

/**
 * Gives the seeded accounts that have no Supabase Auth login one (after a first `supabase start`), and
 * changes nothing else: `serve.ts --keep-data`, in place of resetData().
 */
export async function linkSeededAccounts(): Promise<void> {
  const { API_URL, SECRET_KEY } = supabaseStack();
  await seedAccounts({ url: API_URL, secretKey: SECRET_KEY });
}

/**
 * Makes `names` the shop's only live categories, listed in that order (the API lists the newest
 * first): the live ones are archived, as an admin's delete would, and these created. For the
 * end-to-end tests of how the storefront lays out any number of categories, which the server now
 * renders (a browser route can't stand in for them). resetData() brings the seed back.
 */
export function showOnlyCategories(names: string[]): void {
  const list = names.map((name) => `'${name.replace(/'/g, "''")}'`).join(', ');
  psql(
    supabaseStack().DB_URL,
    `begin;
     update public.categories set deleted_at = now() where deleted_at is null;
     insert into public.categories (name, created_at, updated_at)
       select name, now() - make_interval(secs => position), now() - make_interval(secs => position)
       from unnest(array[${list}]::text[]) with ordinality as listed(name, position);
     commit;`,
  );
}

/**
 * Makes the shop sell exactly `count` brands ("Brand 001"…), each with at least one product on sale:
 * every brand is removed from its products and deleted, the new ones created, and the live products
 * shared out among them in turn (with plain extra products when there are fewer than brands), so
 * "Brand 001" has the most. For the end-to-end tests of how the storefront lays out any number of
 * brands. resetData() brings the seed back.
 */
export function showBrands(count: number): void {
  if (!Number.isInteger(count) || count < 0) throw new Error(`showBrands: ${count} is not a count`);
  psql(
    supabaseStack().DB_URL,
    `begin;
     update public.products set brand_id = null where brand_id is not null;
     delete from public.brands;
     insert into public.brands (name, slug)
       select format('Brand %s', lpad(n::text, 3, '0')), format('brand-%s', lpad(n::text, 3, '0'))
       from generate_series(1, ${count}) as n;
     insert into public.products (category_id, name, selling_price, purchasing_price, track_stock_quantity)
       select (select min(id) from public.categories where deleted_at is null), format('Brand test product %s', n), 100, 50, false
       from generate_series(1, greatest(${count} - (select count(*) from public.products_api where status = 'published'), 0)) as n;
     with live as (select id, row_number() over (order by id) as position from public.products_api where status = 'published'),
          listed as (select id, row_number() over (order by name) as position from public.brands)
     update public.products set brand_id = listed.id
       from live join listed on (live.position - 1) % greatest(${count}, 1) + 1 = listed.position
       where public.products.id = live.id;
     commit;`,
  );
}

/** A city of a test's own courier list (provider "mock"): only test values, never seeded. */
export interface TestCity {
  id: string;
  name: string;
  allowAsOrigin?: boolean;
  allowAsDestination?: boolean;
}

const TEST_CITY_ID = /^[0-9A-Za-z-]{1,20}$/;
const TEST_CITY_NAME = /^[A-Za-z][A-Za-z .()'-]{0,99}$/;

/**
 * Gives the test stack's courier (COURIER_PROVIDER=mock) exactly these cities, as "Update Leopards cities"
 * would save them (replace_courier_cities), so checkout and the courier pages have a list. The app's own
 * data has none (the seed holds no cities); each test run inserts what it needs and clearTestCities() (or
 * the next reset) removes them. Every value is checked before it reaches SQL.
 */
export function setTestCities(cities: readonly TestCity[]): void {
  const rows = cities.map((city) => {
    if (!TEST_CITY_ID.test(city.id) || !TEST_CITY_NAME.test(city.name)) throw new Error(`Not a test city: ${JSON.stringify(city)}`);
    return {
      id: city.id,
      name: city.name,
      allowAsOrigin: city.allowAsOrigin ?? true,
      allowAsDestination: city.allowAsDestination ?? true,
      shipmentTypes: ['overnight', 'detain', 'overland'],
    };
  });
  if (rows.length === 0) throw new Error('setTestCities: give at least one city (clearTestCities() empties the list)');
  const list = JSON.stringify(rows).replace(/'/g, "''");
  psql(
    supabaseStack().DB_URL,
    `begin;
     delete from public.courier_cities where provider = 'mock';
     delete from public.courier_city_syncs where provider = 'mock';
     select public.replace_courier_cities('mock', '${list}'::jsonb);
     commit;`,
  );
}

/** Removes the test courier's cities and their refresh record: checkout then offers pickup only. */
export function clearTestCities(): void {
  psql(
    supabaseStack().DB_URL,
    `begin; delete from public.courier_cities where provider = 'mock'; delete from public.courier_city_syncs where provider = 'mock'; commit;`,
  );
}
