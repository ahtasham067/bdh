import 'server-only';
import { storedStoreHours, type StoreHours } from '@/lib/store-hours';
import { check, db } from './data';

// The shop's opening hours (store_settings.store_hours, lib/store-hours.ts): read by GET /settings and
// GET /store-hours, changed by the admin with PUT /store-hours.

export async function loadStoreHours(): Promise<StoreHours> {
  const rows = check(await db().from('store_settings').select('store_hours').eq('id', 1).limit(1)) as { store_hours: unknown }[];
  return storedStoreHours(rows[0]?.store_hours);
}

export async function saveStoreHours(hours: StoreHours): Promise<void> {
  check(await db().from('store_settings').upsert({ id: 1, store_hours: hours, updated_at: new Date().toISOString() }, ));
}
