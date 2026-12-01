import { LeopardsProvider } from '../leopards';

// jest.environment.js stops every request to Leopards: unit tests must never reach the live account (it
// books real parcels) and CI has no keys.
describe('unit tests never call Leopards', () => {
  test('a request to any leopardscourier.com host fails before it leaves', async () => {
    await expect(fetch('https://merchantapi.leopardscourier.com/api/getAllCities/format/json/', { method: 'POST' })).rejects.toThrow(
      'Unit tests never call Leopards',
    );
    await expect(fetch(new URL('https://merchantapistaging.leopardscourier.com/api/'))).rejects.toThrow('Unit tests never call Leopards');
  });

  test('the Leopards adapter without a stub fetch reaches nothing', async () => {
    const provider = new LeopardsProvider({ apiKey: 'test-key', apiPassword: 'test-password', env: 'production' });
    await expect(provider.cities()).rejects.toMatchObject({ kind: 'unavailable' });
  });
});
