import { courierProvider, liveLeopardsTest, marksTestBookings } from '../index';

// Which bookings are test parcels, and when the admin warns that bookings are REAL. Only stub settings
// here: nothing reaches Leopards.
const LIVE = { LEOPARDS_API_KEY: 'test-key', LEOPARDS_API_PASSWORD: 'test-password', LEOPARDS_ENV: 'production' };

describe('testing with the live Leopards account', () => {
  test('the live account from a build that is not the production site: the admin warns', () => {
    expect(liveLeopardsTest(LIVE)).toBe(true);
    expect(liveLeopardsTest({ ...LIVE, VERCEL_ENV: 'preview' })).toBe(true);
    expect(liveLeopardsTest({ ...LIVE, VERCEL_ENV: 'production' })).toBe(false);
    expect(liveLeopardsTest({ ...LIVE, LEOPARDS_ENV: 'staging' })).toBe(false);
    expect(liveLeopardsTest({ ...LIVE, COURIER_PROVIDER: 'mock' })).toBe(false);
    expect(liveLeopardsTest({})).toBe(false);
  });

  test('every Leopards booking outside the production site is a test parcel; the mock and the production site are not', () => {
    expect(marksTestBookings(courierProvider(LIVE), LIVE)).toBe(true);
    expect(marksTestBookings(courierProvider({ ...LIVE, LEOPARDS_ENV: 'staging' }), {})).toBe(true);
    expect(marksTestBookings(courierProvider(LIVE), { VERCEL_ENV: 'production' })).toBe(false);
    expect(marksTestBookings(courierProvider({ COURIER_PROVIDER: 'mock' }), {})).toBe(false);
    expect(marksTestBookings(null, {})).toBe(false);
  });
});

describe("the courier's own tracking page", () => {
  const { courierTrackingUrl } = jest.requireActual('../index') as typeof import('../index');
  test('only from an https LEOPARDS_TRACKING_URL holding {cn}; never guessed', () => {
    expect(courierTrackingUrl('LE 1/2', { LEOPARDS_TRACKING_URL: 'https://track.example.test/?cn={cn}' })).toBe('https://track.example.test/?cn=LE%201%2F2');
    expect(courierTrackingUrl('LE1', {})).toBeNull();
    expect(courierTrackingUrl('LE1', { LEOPARDS_TRACKING_URL: 'https://track.example.test/' })).toBeNull();
    expect(courierTrackingUrl('LE1', { LEOPARDS_TRACKING_URL: 'http://track.example.test/{cn}' })).toBeNull();
    expect(courierTrackingUrl(null, { LEOPARDS_TRACKING_URL: 'https://track.example.test/{cn}' })).toBeNull();
  });
});
