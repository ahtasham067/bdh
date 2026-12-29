import 'server-only';
import { deliveryCityList, type DeliveryCity } from '@/lib/delivery-cities';
import { courierProvider, courierSetupProblem, CourierError, type CourierCity, type CourierProvider } from '@/lib/server/courier';
import { check, db, fetchRange } from './data';

// The courier's city list (docs/COURIER.md, "Cities"): saved in courier_cities from the courier's own
// answer (Leopards' getAllCities) by "Update Leopards cities" (POST /courier/cities/sync) and the daily
// courier-sync cron, and read from there only: a customer's page never waits for Leopards. The saved list
// survives every failed refresh (replace_courier_cities refuses an empty or a much shorter answer), and
// courier_city_syncs keeps when it last worked and why it last failed. Nothing else writes cities: with
// none saved, checkout offers pickup only.

export interface CitySyncRecord {
  syncedAt: Date | null;
  cityCount: number | null;
  attemptedAt: Date | null;
  error: string | null;
}

/** Where the list is kept: the database (dbCityStore), or a stub in unit tests. */
export interface CityListStore {
  load(provider: string): Promise<CourierCity[]>;
  /** Replaces the saved list in one go; throws CityListRefused when the database refuses the answer. */
  replace(provider: string, cities: readonly CourierCity[]): Promise<number>;
  recordFailure(provider: string, message: string): Promise<void>;
  record(provider: string): Promise<CitySyncRecord | null>;
}

export class CityListRefused extends Error {
  constructor(readonly reason: 'empty' | 'shrank') {
    super(reason);
  }
}

export const CITY_SYNC_MESSAGES = {
  empty: 'Leopards sent an empty city list. The saved list was kept.',
  shrank: (given: number, saved: number) =>
    `Leopards sent only ${given} ${given === 1 ? 'city' : 'cities'}, under half of the ${saved} saved. The saved list was kept.`,
  notSaved: "The city list couldn't be saved. The saved list was kept.",
  unreachable: "Leopards' city list couldn't be fetched. The saved list was kept.",
  off: 'No courier is connected: set the Leopards key, password and environment first.',
} as const;

/** "Update Leopards cities" with no courier connected: which Leopards setting is missing or wrong, when known. */
export function citySyncOffMessage(env: Record<string, string | undefined> = process.env): string {
  const problem = courierSetupProblem(env);
  return problem ? `No courier is connected. ${problem}` : CITY_SYNC_MESSAGES.off;
}

const fromUtc = (value: string | null) => (value ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`) : null);

interface CityRow {
  city_id: string;
  name: string;
  allow_as_origin: boolean | null;
  allow_as_destination: boolean | null;
  shipment_types: string[] | null;
}

interface SyncRow {
  synced_at: string | null;
  city_count: number | null;
  attempted_at: string | null;
  error: string | null;
}

export const dbCityStore: CityListStore = {
  async load(provider) {
    // Paged: the Data API answers at most 1000 rows at a time, and Leopards lists more towns than that.
    const rows = await fetchRange<CityRow>(
      (from, to) =>
        db()
          .from('courier_cities')
          .select('city_id, name, allow_as_origin, allow_as_destination, shipment_types')
          .eq('provider', provider)
          .order('city_id')
          .range(from, to) as unknown as PromiseLike<{ data: CityRow[] | null; error: null }>,
      0,
      50_000,
    );
    return rows.map((row) => ({
      id: row.city_id,
      name: row.name,
      allowAsOrigin: row.allow_as_origin,
      allowAsDestination: row.allow_as_destination,
      shipmentTypes: row.shipment_types,
    }));
  },

  async replace(provider, cities) {
    const result = await db().rpc('replace_courier_cities', {
      p_provider: provider,
      p_cities: cities.map((city) => ({
        id: city.id,
        name: city.name,
        allowAsOrigin: city.allowAsOrigin ?? null,
        allowAsDestination: city.allowAsDestination ?? null,
        shipmentTypes: city.shipmentTypes ?? null,
      })),
    });
    if (result.error) {
      if (result.error.message.includes('empty_city_list')) throw new CityListRefused('empty');
      if (result.error.message.includes('city_list_shrank')) throw new CityListRefused('shrank');
      throw new Error(`${result.error.code ?? ''} ${result.error.message}`);
    }
    return Number(result.data);
  },

  async recordFailure(provider, message) {
    check(await db().rpc('record_courier_city_sync_failure', { p_provider: provider, p_error: message.slice(0, 300) }));
  },

  async record(provider) {
    const rows = check(
      await db().from('courier_city_syncs').select('synced_at, city_count, attempted_at, error').eq('provider', provider).limit(1),
    ) as SyncRow[];
    const row = rows[0];
    if (!row) return null;
    return { syncedAt: fromUtc(row.synced_at), cityCount: row.city_count, attemptedAt: fromUtc(row.attempted_at), error: row.error };
  },
};

/** Whose saved list the shop uses: the configured courier's, else Leopards' (a list saved before its keys went). */
export function cityListProvider(env: Record<string, string | undefined> = process.env): string {
  return courierProvider(env)?.name ?? 'leopards';
}

/** The saved cities parcels may start from (the shop's origin city), one per name, alphabetical. */
export function originCityNames(cities: readonly CourierCity[]): string[] {
  return deliveryCityList(cities.filter((city) => city.allowAsOrigin !== false).map((city) => ({ id: city.id, name: city.name }))).map((city) => city.name);
}

/** Every saved city of a courier, origins too (the booking and the admin's choices). */
export function savedCourierCities(provider: string, store: CityListStore = dbCityStore): Promise<CourierCity[]> {
  return store.load(provider);
}

// The customer list is read on every cart quote, so it is kept in memory while the last refresh is the
// same one (any instance sees a new refresh at once), for at most ten minutes.
const MEMO_MS = 10 * 60 * 1000;
const memo = new Map<string, { stamp: string; at: number; list: DeliveryCity[] }>();

/** Forgets the in-memory list (after a refresh in this instance, and in tests). */
export function forgetDeliveryCities(): void {
  memo.clear();
}

/** The cities customers choose from (lib/delivery-cities.ts): the saved list's delivery cities, or none. */
export async function deliveryCities({
  provider = cityListProvider(),
  store = dbCityStore,
  now = Date.now(),
}: { provider?: string; store?: CityListStore; now?: number } = {}): Promise<DeliveryCity[]> {
  const record = await store.record(provider);
  const stamp = record?.syncedAt?.toISOString() ?? '';
  const kept = memo.get(provider);
  if (kept && kept.stamp === stamp && now - kept.at < MEMO_MS) return kept.list;
  const list = deliveryCityList(await store.load(provider));
  memo.set(provider, { stamp, at: now, list });
  return list;
}

export type CitySyncResult = { ok: true; count: number } | { ok: false; error: string };

/**
 * Fetches the courier's city list once and saves it. Never throws: a failure (the courier, an empty or
 * much shorter answer, the database) keeps the saved list, and its reason is recorded for the admin.
 */
export async function syncCourierCities(provider: CourierProvider, store: CityListStore = dbCityStore): Promise<CitySyncResult> {
  const fail = async (error: string, kind: string): Promise<CitySyncResult> => {
    console.warn(`[courier] cities: refresh failed (${kind}); the saved list was kept`);
    await store.recordFailure(provider.name, error).catch(() => console.warn('[courier] cities: the failure could not be recorded'));
    return { ok: false, error };
  };
  let cities: CourierCity[];
  try {
    cities = await provider.cities();
  } catch (error) {
    if (error instanceof CourierError) return fail(error.message, error.kind);
    return fail(CITY_SYNC_MESSAGES.unreachable, 'error');
  }
  const given = new Set(cities.filter((city) => city.id.trim() && city.name.trim()).map((city) => city.id.trim())).size;
  if (given === 0) return fail(CITY_SYNC_MESSAGES.empty, 'empty');
  try {
    const count = await store.replace(provider.name, cities);
    forgetDeliveryCities();
    console.info(`[courier] cities: ${count} saved`);
    return { ok: true, count };
  } catch (error) {
    if (error instanceof CityListRefused && error.reason === 'empty') return fail(CITY_SYNC_MESSAGES.empty, 'empty');
    if (error instanceof CityListRefused) {
      const saved = await store
        .load(provider.name)
        .then((list) => list.length)
        .catch(() => 0);
      return fail(CITY_SYNC_MESSAGES.shrank(given, saved), 'shrank');
    }
    return fail(CITY_SYNC_MESSAGES.notSaved, 'database');
  }
}

/** The scheduled job refreshes the city list only once its last try is this old (it runs every 30 minutes). */
export const CITY_SYNC_EVERY_MS = 20 * 60 * 60 * 1000;

/** Whether the city list is due its scheduled refresh: never tried, or last tried 20 hours ago or more. */
export async function citySyncDue(provider: string, store: CityListStore = dbCityStore, now = Date.now()): Promise<boolean> {
  const record = await store.record(provider);
  return !record?.attemptedAt || now - record.attemptedAt.getTime() >= CITY_SYNC_EVERY_MS;
}

export interface CityListStatus {
  /** The cities customers can choose from (delivery cities, one per name). */
  cities: number;
  /** Every saved city, origins included. */
  saved: number;
  syncedAt: string | null;
  attemptedAt: string | null;
  /** Why the last refresh failed; null when it worked (or none was tried). */
  error: string | null;
}

/** The admin's view of the saved list: how many cities, the last good refresh, the last failure. */
export async function courierCityStatus(provider: string = cityListProvider(), store: CityListStore = dbCityStore): Promise<CityListStatus> {
  const [cities, record] = await Promise.all([store.load(provider), store.record(provider)]);
  return {
    cities: deliveryCityList(cities).length,
    saved: cities.length,
    syncedAt: record?.syncedAt?.toISOString() ?? null,
    attemptedAt: record?.attemptedAt?.toISOString() ?? null,
    error: record?.error ?? null,
  };
}
