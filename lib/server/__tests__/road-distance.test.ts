import { clearRouteCache, roadDistanceKm, routesConfigured } from '../road-distance';

const SHOP = { lat: 30.6511587, lng: 73.1114003 };
const PIN = { lat: 30.67814, lng: 73.1114 };

const realFetch = global.fetch;
let fetchMock: jest.Mock;

function answer(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

beforeEach(() => {
  clearRouteCache();
  process.env.GOOGLE_MAPS_SERVER_API_KEY = 'server-key';
  delete process.env.GOOGLE_ROUTES_API_BASE;
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  global.fetch = realFetch;
  delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
  jest.restoreAllMocks();
});

test('asks Google Routes for the car route, traffic-unaware, only the distance, and answers road km to 2 decimals', async () => {
  fetchMock.mockResolvedValue(answer(200, { routes: [{ distanceMeters: 3457 }] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: true, km: 3.46 });

  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://routes.googleapis.com/directions/v2:computeRoutes');
  expect(init.method).toBe('POST');
  expect(init.headers).toMatchObject({ 'X-Goog-Api-Key': 'server-key', 'X-Goog-FieldMask': 'routes.distanceMeters', 'Content-Type': 'application/json' });
  expect(JSON.parse(init.body)).toEqual({
    origin: { location: { latLng: { latitude: SHOP.lat, longitude: SHOP.lng } } },
    destination: { location: { latLng: { latitude: PIN.lat, longitude: PIN.lng } } },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_UNAWARE',
  });
  expect(init.signal).toBeInstanceOf(AbortSignal);
});

test('the same spot is 0 km (Google leaves a zero distance out)', async () => {
  fetchMock.mockResolvedValue(answer(200, { routes: [{}] }));
  expect(await roadDistanceKm(SHOP, SHOP)).toEqual({ ok: true, km: 0 });
});

test('no route is "no_route"; anything else that fails is "failed", never a guess', async () => {
  fetchMock.mockResolvedValue(answer(200, {}));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'no_route' });
  fetchMock.mockReset().mockResolvedValue(answer(200, { routes: [] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'no_route' });

  for (const [status, body] of [
    [400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'Invalid JSON payload' } }],
    [403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Routes API has not been used in project' } }],
    [429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }],
    [500, { error: { code: 500, status: 'INTERNAL', message: 'Internal error' } }],
    [502, null],
  ] as const) {
    fetchMock.mockReset().mockResolvedValue(answer(status, body));
    expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'failed' });
  }
  fetchMock.mockReset().mockResolvedValue(answer(200, { routes: [{ distanceMeters: -5 }] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'failed' });
  fetchMock.mockReset().mockRejectedValue(Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'failed' });
});

test('without the key nothing is asked', async () => {
  delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
  expect(routesConfigured()).toBe(false);
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'not_configured' });
  expect(fetchMock).not.toHaveBeenCalled();
});

test('the same shop and pin are asked once a day (cached), and GOOGLE_ROUTES_API_BASE points elsewhere', async () => {
  process.env.GOOGLE_ROUTES_API_BASE = 'http://127.0.0.1:4013/';
  fetchMock.mockResolvedValue(answer(200, { routes: [{ distanceMeters: 1200 }] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: true, km: 1.2 });
  expect(await roadDistanceKm(SHOP, { lat: PIN.lat + 0.000001, lng: PIN.lng })).toEqual({ ok: true, km: 1.2 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:4013/directions/v2:computeRoutes');

  // A failure isn't cached: the next ask tries again.
  clearRouteCache();
  fetchMock
    .mockReset()
    .mockResolvedValueOnce(answer(500, null))
    .mockResolvedValueOnce(answer(200, { routes: [{ distanceMeters: 900 }] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'failed' });
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: true, km: 0.9 });
  delete process.env.GOOGLE_ROUTES_API_BASE;
});
