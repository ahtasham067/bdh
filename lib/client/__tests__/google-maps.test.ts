// The Google Maps loader (lib/client/google-maps.ts): every way the map can fail ends in a reason the
// page can act on, and Google's loader is only asked once.

type Loader = { setOptions: jest.Mock; importLibrary: jest.Mock };

function load(key: string | undefined, importLibrary: jest.Mock = jest.fn(async (name: string) => ({ library: name }))) {
  jest.resetModules();
  if (key === undefined) delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  else process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = key;
  const loader: Loader = { setOptions: jest.fn(), importLibrary };
  jest.doMock('@googlemaps/js-api-loader', () => loader);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const loaded = require('../google-maps') as typeof import('../google-maps');
  return { ...loaded, loader };
}

beforeEach(() => {
  (globalThis as { window?: unknown }).window = {};
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
  delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('without a browser key nothing is loaded', async () => {
  const { loadGoogleMaps, loader } = load(undefined);
  await expect(loadGoogleMaps()).rejects.toMatchObject({ reason: 'no_key' });
  expect(loader.setOptions).not.toHaveBeenCalled();
});

test('loads the maps and marker libraries once, with the key, in English for Pakistan', async () => {
  const { loadGoogleMaps, loader, MAP_ID } = load('browser-key');
  const [first, second] = await Promise.all([loadGoogleMaps(), loadGoogleMaps()]);
  expect(first).toEqual({ maps: { library: 'maps' }, marker: { library: 'marker' } });
  expect(second).toBe(first);
  expect(loader.setOptions).toHaveBeenCalledTimes(1);
  expect(loader.setOptions).toHaveBeenCalledWith({ key: 'browser-key', v: 'weekly', language: 'en', region: 'PK' });
  expect(loader.importLibrary.mock.calls.map(([name]) => name)).toEqual(['maps', 'marker']);
  // Advanced Markers need a Map ID: Google's demo one until the shop's is set.
  expect(MAP_ID).toBe('DEMO_MAP_ID');
});

test('a script that cannot load is "blocked"', async () => {
  const { loadGoogleMaps } = load(
    'browser-key',
    jest.fn(async () => {
      throw new Error('The Google Maps JavaScript API could not load.');
    }),
  );
  await expect(loadGoogleMaps()).rejects.toMatchObject({ reason: 'blocked' });
});

test('a key Google refuses is "auth", for the load and for maps already shown', async () => {
  let release: (value: unknown) => void = () => undefined;
  const { loadGoogleMaps, onMapsAuthFailure } = load(
    'browser-key',
    jest.fn(() => new Promise((resolve) => (release = resolve))),
  );
  const told = jest.fn();
  onMapsAuthFailure(told);
  const loading = loadGoogleMaps();
  (globalThis as unknown as { window: Window }).window.gm_authFailure?.();
  await expect(loading).rejects.toMatchObject({ reason: 'auth' });
  expect(told).toHaveBeenCalledTimes(1);
  release({});
  // From then on, without asking Google again.
  await expect(loadGoogleMaps()).rejects.toMatchObject({ reason: 'auth' });
});

test('no answer in 15 seconds is "timeout"', async () => {
  jest.useFakeTimers();
  const { loadGoogleMaps } = load(
    'browser-key',
    jest.fn(() => new Promise(() => undefined)),
  );
  const loading = loadGoogleMaps();
  jest.advanceTimersByTime(15_000);
  await expect(loading).rejects.toMatchObject({ reason: 'timeout' });
});
