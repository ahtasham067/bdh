import { CourierError, type CourierCity, type CourierProvider } from '@/lib/server/courier';
import {
  CITY_SYNC_MESSAGES,
  CityListRefused,
  citySyncOffMessage,
  courierCityStatus,
  deliveryCities,
  forgetDeliveryCities,
  syncCourierCities,
  type CityListStore,
  type CitySyncRecord,
} from '../courier-cities';

// No database and no courier here: the store is an in-memory stub of this file, the provider a stub
// object, and the cities test values only.
jest.mock('../data', () => ({
  db: () => {
    throw new Error('unit tests use the in-memory store');
  },
  check: (result: { data: unknown }) => result.data,
  fetchRange: async () => [],
}));

class MemoryStore implements CityListStore {
  rows = new Map<string, CourierCity[]>();
  records = new Map<string, CitySyncRecord>();
  loads = 0;
  failReplace: Error | null = null;

  async load(provider: string) {
    this.loads += 1;
    return [...(this.rows.get(provider) ?? [])];
  }
  async replace(provider: string, cities: readonly CourierCity[]) {
    if (this.failReplace) throw this.failReplace;
    const unique = [...new Map(cities.map((city) => [city.id, city])).values()];
    if (unique.length === 0) throw new CityListRefused('empty');
    if (unique.length * 2 < (this.rows.get(provider)?.length ?? 0)) throw new CityListRefused('shrank');
    this.rows.set(provider, unique);
    this.records.set(provider, { syncedAt: new Date(Date.now() + this.records.size), cityCount: unique.length, attemptedAt: new Date(), error: null });
    return unique.length;
  }
  async recordFailure(provider: string, message: string) {
    const record = this.records.get(provider);
    this.records.set(provider, { syncedAt: record?.syncedAt ?? null, cityCount: record?.cityCount ?? null, attemptedAt: new Date(), error: message });
  }
  async record(provider: string) {
    return this.records.get(provider) ?? null;
  }
}

const city = (id: string, name: string, allowAsDestination: boolean | null = true): CourierCity => ({ id, name, allowAsOrigin: true, allowAsDestination });
const LIST = [city('1', 'Alpha'), city('2', 'Bravo'), city('3', 'Charlie'), city('4', 'Delta (origin only)', false)];

function stubProvider(answer: () => Promise<CourierCity[]>): CourierProvider {
  return {
    name: 'leopards',
    label: 'Leopards',
    cities: answer,
    book: async () => {
      throw new Error('not in this test');
    },
    findByReference: async () => [],
    track: async () => {
      throw new Error('not in this test');
    },
    cancel: async () => undefined,
  } as CourierProvider;
}

beforeEach(() => {
  forgetDeliveryCities();
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('refreshing the courier city list', () => {
  test('saves the courier list and records it', async () => {
    const store = new MemoryStore();
    expect(
      await syncCourierCities(
        stubProvider(async () => LIST),
        store,
      ),
    ).toEqual({ ok: true, count: 4 });
    expect(store.rows.get('leopards')).toHaveLength(4);
    expect(store.records.get('leopards')?.error).toBeNull();
  });

  test('a courier failure keeps the saved list and records why', async () => {
    const store = new MemoryStore();
    await syncCourierCities(
      stubProvider(async () => LIST),
      store,
    );
    const result = await syncCourierCities(
      stubProvider(async () => {
        throw new CourierError('timeout', "Leopards didn't answer in time.");
      }),
      store,
    );
    expect(result).toEqual({ ok: false, error: "Leopards didn't answer in time." });
    expect(store.rows.get('leopards')).toHaveLength(4);
    expect(store.records.get('leopards')).toMatchObject({ error: "Leopards didn't answer in time.", cityCount: 4 });
  });

  test('an unexpected error keeps the list with a general reason (never the raw error)', async () => {
    const store = new MemoryStore();
    const result = await syncCourierCities(
      stubProvider(async () => {
        throw new TypeError('socket hang up 10.0.0.1');
      }),
      store,
    );
    expect(result).toEqual({ ok: false, error: CITY_SYNC_MESSAGES.unreachable });
  });

  test('an empty answer never empties the list', async () => {
    const store = new MemoryStore();
    await syncCourierCities(
      stubProvider(async () => LIST),
      store,
    );
    expect(
      await syncCourierCities(
        stubProvider(async () => []),
        store,
      ),
    ).toEqual({ ok: false, error: CITY_SYNC_MESSAGES.empty });
    expect(
      await syncCourierCities(
        stubProvider(async () => [city(' ', ' ')]),
        store,
      ),
    ).toEqual({ ok: false, error: CITY_SYNC_MESSAGES.empty });
    expect(store.rows.get('leopards')).toHaveLength(4);
  });

  test('a much shorter answer is refused and the list kept', async () => {
    const store = new MemoryStore();
    await syncCourierCities(
      stubProvider(async () => LIST),
      store,
    );
    expect(
      await syncCourierCities(
        stubProvider(async () => [city('1', 'Alpha')]),
        store,
      ),
    ).toEqual({ ok: false, error: CITY_SYNC_MESSAGES.shrank(1, 4) });
    expect(store.rows.get('leopards')).toHaveLength(4);
  });

  test('a database failure keeps the list', async () => {
    const store = new MemoryStore();
    store.failReplace = new Error('connection reset');
    expect(
      await syncCourierCities(
        stubProvider(async () => LIST),
        store,
      ),
    ).toEqual({ ok: false, error: CITY_SYNC_MESSAGES.notSaved });
  });
});

describe('the customer city list', () => {
  test('is built from the saved courier list: delivery cities only', async () => {
    const store = new MemoryStore();
    store.rows.set('leopards', LIST);
    expect(await deliveryCities({ provider: 'leopards', store })).toEqual([
      { name: 'Alpha', id: '1' },
      { name: 'Bravo', id: '2' },
      { name: 'Charlie', id: '3' },
    ]);
  });

  test('is empty when nothing is saved (checkout then offers pickup only)', async () => {
    expect(await deliveryCities({ provider: 'leopards', store: new MemoryStore() })).toEqual([]);
  });

  test('each courier keeps its own list', async () => {
    const store = new MemoryStore();
    store.rows.set('mock', [city('9', 'Other')]);
    expect(await deliveryCities({ provider: 'leopards', store })).toEqual([]);
  });

  test('is kept in memory until the next refresh', async () => {
    const store = new MemoryStore();
    await syncCourierCities(
      stubProvider(async () => LIST),
      store,
    );
    await deliveryCities({ provider: 'leopards', store });
    const loads = store.loads;
    await deliveryCities({ provider: 'leopards', store });
    expect(store.loads).toBe(loads);
    await syncCourierCities(
      stubProvider(async () => [...LIST, city('5', 'Echo')]),
      store,
    );
    expect(await deliveryCities({ provider: 'leopards', store })).toHaveLength(4);
    expect(store.loads).toBe(loads + 1);
  });

  test('the admin status counts the delivery cities and shows the last failure', async () => {
    const store = new MemoryStore();
    await syncCourierCities(
      stubProvider(async () => LIST),
      store,
    );
    await syncCourierCities(
      stubProvider(async () => []),
      store,
    );
    expect(await courierCityStatus('leopards', store)).toMatchObject({ cities: 3, saved: 4, error: CITY_SYNC_MESSAGES.empty });
    expect(await courierCityStatus('mock', store)).toEqual({ cities: 0, saved: 0, syncedAt: null, attemptedAt: null, error: null });
  });
});

describe('"Update Leopards cities" with no courier connected', () => {
  test('says which Leopards setting is missing or wrong, by name only', () => {
    expect(citySyncOffMessage({ LEOPARDS_API_KEY: 'k', LEOPARDS_API_PASSWORD: 'p', LEOPARDS_ENV: 'live' })).toMatch(
      /^No courier is connected\. Wrong environment: LEOPARDS_ENV must be production or staging\./,
    );
    expect(citySyncOffMessage({ LEOPARDS_ENV: 'production' })).toMatch(
      /^No courier is connected\. Missing credentials: LEOPARDS_API_KEY and LEOPARDS_API_PASSWORD are not set\./,
    );
    // The mock refused on Vercel production: the general sentence.
    expect(citySyncOffMessage({ COURIER_PROVIDER: 'mock', VERCEL_ENV: 'production' })).toBe(CITY_SYNC_MESSAGES.off);
  });
});
