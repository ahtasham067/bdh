import {
  cleanLeopardsError,
  leopardsConfig,
  leopardsDelivered,
  leopardsSetup,
  leopardsTime,
  LeopardsProvider,
  LEOPARDS_BASE_URLS,
  LEOPARDS_MESSAGES,
  type LeopardsConfig,
} from '../leopards';
import { courierSetupProblem } from '../index';
import { CourierError, type BookingRequest } from '../types';

// The Leopards adapter against Leopards' eCom Merchant API document v2.0, with `fetch` stubbed: the URLs,
// what each call sends (the key and password in the body only), how answers and failures are read.

const CONFIG: LeopardsConfig = { apiKey: 'test-key', apiPassword: 'test-password', env: 'staging' };

interface Call {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

function stub(answer: unknown, status = 200) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    if (answer instanceof Error) throw answer;
    return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, provider: new LeopardsProvider(CONFIG, fetcher) };
}

async function failure(promise: Promise<unknown>): Promise<CourierError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof CourierError) return error;
    throw error;
  }
  throw new Error('expected a CourierError');
}

const REQUEST: BookingRequest = {
  reference: 'BDH-1024',
  consignee: { name: 'Sara Customer', phone: '03001234567', address: 'Flat 5, Gulberg, Lahore', email: 'sara@example.com' },
  shipper: { name: 'Bharawan Di Hatti', phone: '03247888628', email: 'shop@example.com', address: 'Bharawan Di Hatti, Urdu Bazar, Sahiwal, Punjab, Pakistan' },
  originCityId: '475',
  cityId: '789',
  weightGrams: 1500,
  pieces: 1,
  codAmount: 2150,
  instructions: 'Call before delivery',
  shipmentType: 'overnight',
};

describe('configuration', () => {
  test('all three settings, the mode staging or production', () => {
    expect(leopardsConfig({ LEOPARDS_API_KEY: 'k', LEOPARDS_API_PASSWORD: 'p', LEOPARDS_ENV: 'staging' })).toEqual({
      apiKey: 'k',
      apiPassword: 'p',
      env: 'staging',
    });
    expect(leopardsConfig({ LEOPARDS_API_KEY: 'k', LEOPARDS_API_PASSWORD: 'p', LEOPARDS_ENV: 'live' })).toBeNull();
    expect(leopardsConfig({ LEOPARDS_API_KEY: 'k', LEOPARDS_ENV: 'production' })).toBeNull();
  });

  test('values cleaned of pasted spaces, line breaks and surrounding quotes; the environment in any case', () => {
    expect(leopardsConfig({ LEOPARDS_API_KEY: '  "k1"\n', LEOPARDS_API_PASSWORD: "'p1'\r\n", LEOPARDS_ENV: ' Production\n' })).toEqual({
      apiKey: 'k1',
      apiPassword: 'p1',
      env: 'production',
    });
    expect(leopardsConfig({ LEOPARDS_API_KEY: '\u201Ck2\u201D', LEOPARDS_API_PASSWORD: '\u200Bp2', LEOPARDS_ENV: 'STAGING' })).toEqual({
      apiKey: 'k2',
      apiPassword: 'p2',
      env: 'staging',
    });
    // Only a matching pair around the whole value goes: quotes inside stay.
    expect(leopardsConfig({ LEOPARDS_API_KEY: 'a"b', LEOPARDS_API_PASSWORD: '"p', LEOPARDS_ENV: 'staging' })).toMatchObject({
      apiKey: 'a"b',
      apiPassword: '"p',
    });
    expect(leopardsConfig({ LEOPARDS_API_KEY: '""', LEOPARDS_API_PASSWORD: 'p', LEOPARDS_ENV: 'staging' })).toBeNull();
  });

  test('says which setting is missing or wrong, by name only', () => {
    const missing = leopardsSetup({ LEOPARDS_API_KEY: 'secret-key-value', LEOPARDS_ENV: 'production' });
    expect(missing).toEqual({ ok: false, kind: 'missing', message: LEOPARDS_MESSAGES.missing(['LEOPARDS_API_PASSWORD']) });
    expect(LEOPARDS_MESSAGES.missing(['LEOPARDS_API_PASSWORD'])).toMatch(/^Missing credentials: LEOPARDS_API_PASSWORD is not set\./);
    expect(leopardsSetup({})).toMatchObject({
      kind: 'missing',
      message: expect.stringMatching(/^Missing credentials: LEOPARDS_API_KEY, LEOPARDS_API_PASSWORD and LEOPARDS_ENV are not set\./),
    });
    expect(leopardsSetup({ LEOPARDS_API_KEY: 'k', LEOPARDS_API_PASSWORD: 'p' })).toMatchObject({
      kind: 'environment',
      message: expect.stringMatching(/^Wrong environment: LEOPARDS_ENV is not set\./),
    });
    const wrong = leopardsSetup({ LEOPARDS_API_KEY: 'k', LEOPARDS_API_PASSWORD: 'p', LEOPARDS_ENV: 'prod-typo' });
    expect(wrong).toMatchObject({ kind: 'environment', message: expect.stringMatching(/^Wrong environment: LEOPARDS_ENV must be production or staging\./) });
    // Never a value, not even the wrong environment's.
    expect(JSON.stringify([missing, wrong])).not.toMatch(/secret-key-value|prod-typo/);
  });

  test('the admin learns why no courier is connected; nothing for the mock or a connected courier', () => {
    expect(courierSetupProblem({ LEOPARDS_API_KEY: 'k', LEOPARDS_ENV: 'production' })).toMatch(/^Missing credentials: LEOPARDS_API_PASSWORD/);
    expect(courierSetupProblem({ COURIER_PROVIDER: 'mock' })).toBeNull();
    expect(courierSetupProblem({ LEOPARDS_API_KEY: 'k', LEOPARDS_API_PASSWORD: 'p', LEOPARDS_ENV: 'production' })).toBeNull();
  });

  test("the document's base URLs", () => {
    expect(LEOPARDS_BASE_URLS).toEqual({
      staging: 'https://merchantapistaging.leopardscourier.com/api/',
      production: 'https://merchantapi.leopardscourier.com/api/',
    });
  });
});

describe('booking (bookPacket)', () => {
  test('a JSON POST to the staging URL with every field the document names; the key and password only in the body', async () => {
    const { calls, provider } = stub({ status: 1, error: 0, track_number: 'LE7512345678', slip_link: 'https://example.com/slip/1' });
    await expect(provider.book(REQUEST)).resolves.toEqual({
      trackingNumber: 'LE7512345678',
      slipUrl: 'https://example.com/slip/1',
      // Leopards' own answer, kept on the shipment for reference.
      raw: { status: 1, error: 0, track_number: 'LE7512345678', slip_link: 'https://example.com/slip/1' },
    });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.url).toBe('https://merchantapistaging.leopardscourier.com/api/bookPacket/format/json/');
    expect(call.url).not.toContain('test-key');
    expect(call.init.method).toBe('POST');
    expect((call.init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
    expect(call.body).toEqual({
      api_key: 'test-key',
      api_password: 'test-password',
      booked_packet_weight: 1500,
      booked_packet_no_piece: 1,
      booked_packet_collect_amount: 2150,
      booked_packet_order_id: 'BDH-1024',
      origin_city: 475,
      destination_city: 789,
      shipment_name_eng: 'Bharawan Di Hatti',
      shipment_email: 'shop@example.com',
      shipment_phone: '03247888628',
      shipment_address: 'Bharawan Di Hatti, Urdu Bazar, Sahiwal, Punjab, Pakistan',
      consignment_name_eng: 'Sara Customer',
      consignment_phone: '03001234567',
      consignment_address: 'Flat 5, Gulberg, Lahore',
      consignment_email: 'sara@example.com',
      special_instructions: 'Call before delivery',
      shipment_type: 'overnight',
    });
  });

  test('production URL; no email and no shipment type left out (the courier default)', async () => {
    const calls: Call[] = [];
    const provider = new LeopardsProvider({ ...CONFIG, env: 'production' }, async (url, init) => {
      calls.push({ url, init, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ status: '1', error: '0', track_number: 'LE1', slip_link: null }));
    });
    await provider.book({ ...REQUEST, consignee: { ...REQUEST.consignee, email: null }, shipmentType: null });
    expect(calls[0].url).toBe('https://merchantapi.leopardscourier.com/api/bookPacket/format/json/');
    expect(calls[0].body).not.toHaveProperty('consignment_email');
    expect(calls[0].body).not.toHaveProperty('shipment_type');
  });

  test('a refusal in words, cleaned of phone numbers and emails', async () => {
    const { provider } = stub({ status: 0, error: 'Consignee phone 0300-1234567 for sara@example.com is invalid', track_number: null, slip_link: null });
    const error = await failure(provider.book(REQUEST));
    expect(error.kind).toBe('refused');
    expect(error.message).toBe('Leopards refused the booking: Consignee phone [number] for [email] is invalid');
  });

  test('field errors (an object) are joined; a city error is an invalid city', async () => {
    const { provider } = stub({ status: 0, error: { destination_city: 'Destination City is required' } });
    const error = await failure(provider.book(REQUEST));
    expect(error.kind).toBe('invalid_city');
    expect(error.message).toContain('Destination City is required');
  });

  test('wrong key or password; a duplicate', async () => {
    expect((await failure(stub({ status: 0, error: 'Invalid API Key or Password' }).provider.book(REQUEST))).kind).toBe('auth');
    expect((await failure(stub({}, 401).provider.book(REQUEST))).kind).toBe('auth');
    expect((await failure(stub({ status: 0, error: 'Order ID already exists' }).provider.book(REQUEST))).kind).toBe('duplicate');
  });

  test('booked without a number: unavailable, so a retry looks it up', async () => {
    expect((await failure(stub({ status: 1, error: 0, track_number: '' }).provider.book(REQUEST))).kind).toBe('unavailable');
  });

  test('timeouts, network failures, server errors and unreadable answers', async () => {
    const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    expect((await failure(stub(timeout).provider.book(REQUEST))).kind).toBe('timeout');
    expect((await failure(stub(new TypeError('fetch failed')).provider.book(REQUEST))).kind).toBe('unavailable');
    expect((await failure(stub({ status: 1 }, 502).provider.book(REQUEST))).kind).toBe('unavailable');
    expect((await failure(stub('<html>maintenance</html>').provider.book(REQUEST))).kind).toBe('unavailable');
  });

  test('rejected credentials name the server tried: the live one, or staging (a live key needs production)', async () => {
    const staging = await failure(stub({ status: 0, error: 'Invalid API Key or Password' }).provider.cities());
    expect(staging).toMatchObject({ kind: 'auth', message: LEOPARDS_MESSAGES.auth('staging') });
    expect(staging.message).toMatch(/^Wrong environment or rejected credentials: Leopards' staging \(test\) server/);
    expect(staging.message).toContain('LEOPARDS_ENV=production');

    const live = new LeopardsProvider({ ...CONFIG, env: 'production' }, async () => new Response('{}', { status: 401 }));
    const rejected = await failure(live.cities());
    expect(rejected).toMatchObject({ kind: 'auth', message: LEOPARDS_MESSAGES.auth('production') });
    expect(rejected.message).toMatch(/^Rejected credentials: Leopards' live server didn't accept LEOPARDS_API_KEY and LEOPARDS_API_PASSWORD/);

    const cancel = await failure(stub({ status: 0, error: 'Unauthorized' }).provider.cancel('LE1'));
    expect(cancel).toMatchObject({ kind: 'auth', message: LEOPARDS_MESSAGES.auth('staging') });
  });

  test('no message names the key or the password', async () => {
    for (const answer of [{ status: 0, error: 'nope' }, new TypeError('fetch failed')]) {
      const error = await failure(stub(answer).provider.book(REQUEST));
      expect(error.message).not.toMatch(/test-key|test-password/);
    }
  });
});

describe('cities (getAllCities)', () => {
  test('ids as text, the flags and the shipment types', async () => {
    const { calls, provider } = stub({
      status: 1,
      error: '0',
      city_list: [
        { id: 789, name: 'Lahore', shipment_type: ['overnight', 'detain'], allow_as_origin: true, allow_as_destination: true },
        { id: '12', name: ' Sahiwal ', shipment_type: [], allow_as_origin: '1', allow_as_destination: '0' },
        { id: null, name: 'Broken' },
      ],
    });
    await expect(provider.cities()).resolves.toEqual([
      { id: '789', name: 'Lahore', allowAsOrigin: true, allowAsDestination: true, shipmentTypes: ['overnight', 'detain'] },
      { id: '12', name: 'Sahiwal', allowAsOrigin: true, allowAsDestination: false, shipmentTypes: [] },
    ]);
    expect(calls[0].url).toBe('https://merchantapistaging.leopardscourier.com/api/getAllCities/format/json/');
  });
});

describe('finding a booking by its reference (getShipmentDetailsByOrderID)', () => {
  test('the bookings held for exactly that reference', async () => {
    const { calls, provider } = stub({
      status: 1,
      error: '',
      data: [
        { track_number: 'LE1', booked_packet_order_id: 'BDH-1024', booked_packet_status: 'Pickup Request not Send', booking_date: '2026/11/28' },
        { track_number: 'LE2', booked_packet_order_id: 'BDH-10245', booked_packet_status: 'Delivered' },
      ],
    });
    await expect(provider.findByReference('BDH-1024')).resolves.toEqual([{ trackingNumber: 'LE1', status: 'Pickup Request not Send', bookedAt: '2026-11-28' }]);
    expect(calls[0].body.shipment_order_id).toEqual(['BDH-1024']);
  });

  test('"not found" is none; any other error leaves it unknown (never book blind)', async () => {
    await expect(stub({ status: 0, error: 'No record found' }).provider.findByReference('BDH-1')).resolves.toEqual([]);
    const error = await failure(stub({ status: 0, error: 'Something else' }).provider.findByReference('BDH-1'));
    expect(error.kind).toBe('unavailable');
  });
});

describe('tracking (trackBookedPacket)', () => {
  test('the status, the events in time order (both spellings), delivered only for "Delivered"', async () => {
    const { calls, provider } = stub({
      status: 1,
      error: 0,
      packet_list: [
        {
          track_number: 'LE1',
          booked_packet_status: 'Delivered',
          activity_date: '2026-11-28 14:05:00',
          'Tracking Detail': [
            { Staus: 'Assigned to courier', 'Activity Date': '2026-11-28 09:00:00', Reason: '' },
            { Status: 'Arrived at station', 'Activity Date': '2026-11-27 18:30:00', Reason: 'Lahore', 'Reciever Name': 'S. Customer' },
          ],
        },
      ],
    });
    const tracking = await provider.track('LE1');
    expect(calls[0].body.track_numbers).toBe('LE1');
    expect(tracking).toEqual({
      status: 'Delivered',
      at: '2026-11-28T09:05:00.000Z',
      delivered: true,
      events: [
        { status: 'Arrived at station', at: '2026-11-27T13:30:00.000Z', detail: 'Lahore' },
        { status: 'Assigned to courier', at: '2026-11-28T04:00:00.000Z', detail: null },
      ],
    });
    // The receiver's name is never kept.
    expect(JSON.stringify(tracking)).not.toContain('S. Customer');
  });

  test('an unknown consignment', async () => {
    expect((await failure(stub({ status: 1, error: 0, packet_list: [] }).provider.track('LE9'))).kind).toBe('refused');
  });
});

describe('cancelling (cancelBookedPackets)', () => {
  test('cancelled, or refused in words', async () => {
    const ok = stub({ status: '1', error: 'null' });
    await expect(ok.provider.cancel('LE1')).resolves.toBeUndefined();
    expect(ok.calls[0].body.cn_numbers).toBe('LE1');
    const refused = await failure(stub({ status: 0, error: { LE1: 'Packet already picked' } }).provider.cancel('LE1'));
    expect(refused.kind).toBe('not_cancellable');
    expect(refused.message).toBe("Leopards didn't cancel it: Packet already picked");
  });
});

describe('helpers', () => {
  test('times: Pakistan time to ISO; a date alone is no time', () => {
    expect(leopardsTime('2026-11-28 9:05:00')).toBe('2026-11-28T04:05:00.000Z');
    expect(leopardsTime('2026-11-28', '17:45')).toBe('2026-11-28T12:45:00.000Z');
    expect(leopardsTime('2026-11-28')).toBeNull();
    expect(leopardsTime('28/11/26')).toBeNull();
  });

  test('delivered to the customer, not to a warehouse or vendor', () => {
    expect(leopardsDelivered('Delivered')).toBe(true);
    expect(leopardsDelivered('DV')).toBe(true);
    expect(leopardsDelivered('Delivered to Warehouse')).toBe(false);
    expect(leopardsDelivered('Returned to Shipper')).toBe(false);
  });

  test('cleaned errors', () => {
    expect(cleanLeopardsError('0')).toBe('no reason given');
    expect(cleanLeopardsError({ 'bookPacket - 0': { a: 'Weight is required', b: 'Phone +92 300 1234567 bad' } })).toBe(
      'Weight is required; Phone [number] bad',
    );
    expect(cleanLeopardsError('x'.repeat(300))).toHaveLength(200);
  });
});
