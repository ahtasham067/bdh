import 'server-only';
import type { PostgrestError } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/server/supabase';
import { RecordNotFound } from './http';

export const db = () => supabaseAdmin();

export function check<T>(result: { data: T; error: PostgrestError | null }): T {
  if (result.error) throw new Error(`${result.error.code ?? ''} ${result.error.message}`);
  return result.data;
}

/** Postgres rejected the id itself (e.g. beyond bigint): Rails would simply not find the record. */
export function isInvalidLookup(error: PostgrestError | null): boolean {
  return error?.code === '22003' || error?.code === '22P02';
}

const PAGE = 1000;

/**
 * Rows [offset, offset + limit) of a query, fetched in pages because the Data API caps each response
 * (1000 rows by default) while Rails answered e.g. perPage=10000 in one go.
 */
export async function fetchRange<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>,
  offset: number,
  limit: number,
): Promise<T[]> {
  const rows: T[] = [];
  while (rows.length < limit) {
    const from = offset + rows.length;
    const size = Math.min(PAGE, limit - rows.length);
    const page = check(await build(from, from + size - 1)) ?? [];
    rows.push(...page);
    if (page.length < size) break;
  }
  return rows;
}

/**
 * `Model.find_by(original_id: id) || Model.find(id)`. `live` leaves archived (soft-deleted) rows out,
 * for tables that have `deleted_at`.
 */
export async function findByOriginalIdOrId<T>(table: string, columns: string, id: number, { live = false } = {}): Promise<T> {
  for (const column of ['original_id', 'id']) {
    let query = db().from(table).select(columns).eq(column, id);
    if (live) query = query.is('deleted_at', null);
    const { data, error } = await query.limit(1);
    if (error && !isInvalidLookup(error)) throw new Error(`${error.code} ${error.message}`);
    if (data && data.length > 0) return data[0] as T;
  }
  throw new RecordNotFound(`${table} ${id}`);
}
