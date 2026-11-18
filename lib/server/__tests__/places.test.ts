import { placeDetails, placesEnabled, suggestPlaces } from '../places';

jest.mock('server-only', () => ({}));

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  jest.restoreAllMocks();
});

function answer(body: unknown, status = 200) {
  return jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }) as never);
}

test('off without the key', () => {
  delete process.env.GOOGLE_MAPS_SERVER_API_KEY;
  expect(placesEnabled()).toBe(false);
  process.env.GOOGLE_MAPS_SERVER_API_KEY = 'k';
  expect(placesEnabled()).toBe(true);
});

test('suggestions: places in Pakistan, with the key in a header and the session token', async () => {
  process.env.GOOGLE_MAPS_SERVER_API_KEY = 'secret-key';
  const fetched = answer({
    suggestions: [
      {
        placePrediction: {
          placeId: 'ChIJfarid',
          text: { text: 'Farid Town, Sahiwal, Pakistan' },
          structuredFormat: { mainText: { text: 'Farid Town' }, secondaryText: { text: 'Sahiwal, Pakistan' } },
        },
      },
      { queryPrediction: { text: { text: 'farid' } } },
    ],
  });
  expect(await suggestPlaces('  Farid  ', 'session-12345678')).toEqual([
    { placeId: 'ChIJfarid', label: 'Farid Town, Sahiwal, Pakistan', main: 'Farid Town', secondary: 'Sahiwal, Pakistan' },
  ]);
  const [url, init] = fetched.mock.calls[0] as [string, RequestInit];
  expect(url).toBe('https://places.googleapis.com/v1/places:autocomplete');
  expect((init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('secret-key');
  expect(JSON.parse(String(init.body))).toEqual({ input: 'Farid', includedRegionCodes: ['pk'], languageCode: 'en', sessionToken: 'session-12345678' });
  expect(await suggestPlaces('F', null)).toEqual([]);
});

test('details: location, address and city; ids that are not places are refused before asking', async () => {
  process.env.GOOGLE_MAPS_SERVER_API_KEY = 'k';
  const fetched = answer({
    id: 'ChIJfarid',
    formattedAddress: 'Farid Town, Sahiwal, Pakistan',
    location: { latitude: 30.676612345, longitude: 73.052442 },
    addressComponents: [{ longText: 'Sahiwal', types: ['locality', 'political'] }],
  });
  expect(await placeDetails('ChIJfarid', null)).toEqual({
    placeId: 'ChIJfarid',
    address: 'Farid Town, Sahiwal, Pakistan',
    city: 'Sahiwal',
    lat: 30.676612,
    lng: 73.052442,
  });
  expect((fetched.mock.calls[0][1] as RequestInit & { headers: Record<string, string> }).headers['X-Goog-FieldMask']).toBe(
    'id,formattedAddress,location,addressComponents',
  );
  expect(await placeDetails('../../etc', null)).toBeNull();
  expect(fetched).toHaveBeenCalledTimes(1);
});

test('a failed request throws (the route answers 502)', async () => {
  process.env.GOOGLE_MAPS_SERVER_API_KEY = 'k';
  answer({ error: 'denied' }, 403);
  await expect(suggestPlaces('Sahiwal', null)).rejects.toThrow('places 403');
});
