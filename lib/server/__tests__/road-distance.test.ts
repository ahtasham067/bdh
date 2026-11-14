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
  process.env.ORS_API_KEY = 'ors-key';
  delete process.env.ORS_BASE_URL;
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  global.fetch = realFetch;
  delete process.env.ORS_API_KEY;
  jest.restoreAllMocks();
});

test("asks openrouteservice for the car route, [lng, lat] first, and answers road km to 2 decimals", async () => {
  fetchMock.mockResolvedValue(answer(200, { routes: [{ summary: { distance: 3456.7, duration: 400 } }] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: true, km: 3.46 });

  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://api.heigit.org/openrouteservice/v2/directions/driving-car');
  expect(init.method).toBe('POST');
  expect(init.headers).toMatchObject({ Authorization: 'ors-key', 'Content-Type': 'application/json' });
  expect(JSON.parse(init.body)).toEqual({
    coordinates: [
      [SHOP.lng, SHOP.lat],
      [PIN.lng, PIN.lat],
    ],
    radiuses: [1000, 1000],
    instructions: false,
  });
  expect(init.signal).toBeInstanceOf(AbortSignal);
});

test('the same spot is 0 km (openrouteservice leaves the distance out)', async () => {
  fetchMock.mockResolvedValue(answer(200, { routes: [{ summary: {} }] }));
  expect(await roadDistanceKm(SHOP, SHOP)).toEqual({ ok: true, km: 0 });
});

test('no road near the pin, or no route, is "no_route"; anything else that fails is "failed", never a guess', async () => {
  fetchMock.mockResolvedValue(answer(404, { error: { code: 2010, message: 'Could not find routable point within a radius of 1000.0 meters' } }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'no_route' });
  fetchMock.mockReset().mockResolvedValue(answer(404, { error: { code: 2009, message: 'Route could not be found' } }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'no_route' });
  fetchMock.mockReset().mockResolvedValue(answer(200, { routes: [] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'no_route' });

  for (const [status, body] of [
    [403, { error: 'Access to this API has been disallowed' }],
    [429, { error: 'Rate Limit Exceeded' }],
    [500, { error: { code: 2099, message: 'Unknown internal error' } }],
    [502, null],
  ] as const) {
    fetchMock.mockReset().mockResolvedValue(answer(status, body));
    expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'failed' });
  }
  fetchMock.mockReset().mockRejectedValue(Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'failed' });
});

test('without the key nothing is asked', async () => {
  delete process.env.ORS_API_KEY;
  expect(routesConfigured()).toBe(false);
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'not_configured' });
  expect(fetchMock).not.toHaveBeenCalled();
});

test('the same shop and pin are asked once a day (cached), and ORS_BASE_URL points elsewhere', async () => {
  process.env.ORS_BASE_URL = 'http://127.0.0.1:4013/';
  fetchMock.mockResolvedValue(answer(200, { routes: [{ summary: { distance: 1200 } }] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: true, km: 1.2 });
  expect(await roadDistanceKm(SHOP, { lat: PIN.lat + 0.000001, lng: PIN.lng })).toEqual({ ok: true, km: 1.2 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:4013/v2/directions/driving-car');

  // A failure isn't cached: the next ask tries again.
  clearRouteCache();
  fetchMock.mockReset().mockResolvedValueOnce(answer(500, null)).mockResolvedValueOnce(answer(200, { routes: [{ summary: { distance: 900 } }] }));
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: false, reason: 'failed' });
  expect(await roadDistanceKm(SHOP, PIN)).toEqual({ ok: true, km: 0.9 });
});
