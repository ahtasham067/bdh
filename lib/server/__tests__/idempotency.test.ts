import { randomBytes } from 'node:crypto';

// The database and the session are stand-ins: every write is recorded with its filters.
interface Call {
  op: string;
  values?: Record<string, unknown>;
  filters: Array<[string, string, unknown]>;
}
const calls: Call[] = [];
let writeError: { message: string } | null = null;
const rpc = jest.fn();
const currentUser = jest.fn();
const currentAdmin = jest.fn();

function recorded(op: string, values?: Record<string, unknown>) {
  const call: Call = { op, values, filters: [] };
  calls.push(call);
  const chain = {
    eq: (column: string, value: unknown) => {
      call.filters.push(['eq', column, value]);
      return chain;
    },
    is: (column: string, value: unknown) => {
      call.filters.push(['is', column, value]);
      return chain;
    },
    then: (resolve: (result: { error: { message: string } | null }) => unknown) => resolve({ error: writeError }),
  };
  return chain;
}

jest.mock('@/lib/server/supabase', () => ({
  supabaseAdmin: () => ({
    rpc: (...args: unknown[]) => rpc(...args),
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => recorded(`update ${table}`, values),
      delete: () => recorded(`delete ${table}`),
    }),
  }),
}));
jest.mock('@/lib/server/backend/auth', () => ({
  Authentication: jest.fn().mockImplementation(() => ({ currentUser, currentAdmin })),
}));

import { guestActor, guestTokenActor, requestHash } from '@/lib/idempotency';
import {
  claimedIdempotencyKey,
  expireOrderRequests,
  idempotencySecret,
  openGuestToken,
  orderActor,
  paymentActor,
  sealGuestToken,
  startIdempotent,
} from '../idempotency';

const KEY = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b'; // a test Idempotency-Key, not a secret: gitleaks:allow
const SECRET = randomBytes(32).toString('base64');
const TOKEN = 'A'.repeat(20) + '_-' + 'b'.repeat(21); // 43 characters, as createGuestToken makes them
const ACTOR = 'user:7';
const body = { items: [{ id: 1, quantity: 2 }], paymentMethod: 'cod' };

const request = (headers: Record<string, string> = {}) => new Request('https://www.example.com/api/orders', { method: 'POST', headers });
const withKey = (key = KEY) => request({ 'Idempotency-Key': key });
const actorOf = jest.fn(async () => ACTOR as string | null);

let errors: jest.SpyInstance;
beforeEach(() => {
  process.env.IDEMPOTENCY_SECRET = SECRET;
  calls.length = 0;
  writeError = null;
  rpc.mockReset();
  actorOf.mockClear();
  currentUser.mockReset().mockResolvedValue(null);
  currentAdmin.mockReset().mockResolvedValue(null);
  errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => errors.mockRestore());
afterAll(() => delete process.env.IDEMPOTENCY_SECRET);

describe('IDEMPOTENCY_SECRET', () => {
  test('32 random bytes in base64 or base64url, spaces aside', () => {
    const bytes = randomBytes(32);
    expect(idempotencySecret({ IDEMPOTENCY_SECRET: bytes.toString('base64') })).toEqual(bytes);
    expect(idempotencySecret({ IDEMPOTENCY_SECRET: ` ${bytes.toString('base64url')}\n` })).toEqual(bytes);
  });

  test('unset or not 32 bytes: none, said once by name, never the value', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('../idempotency') as typeof import('../idempotency');
      expect(fresh.idempotencySecret({})).toBeNull();
      expect(fresh.idempotencySecret({ IDEMPOTENCY_SECRET: '  ' })).toBeNull();
      expect(errors).toHaveBeenCalledTimes(1);
      expect(String(errors.mock.calls[0][0])).toContain('IDEMPOTENCY_SECRET is not set');
      const short = randomBytes(16).toString('base64');
      for (const value of [short, 'not base64 at all, but long enough to look like a key!!', randomBytes(48).toString('base64')]) {
        expect(fresh.idempotencySecret({ IDEMPOTENCY_SECRET: value })).toBeNull();
      }
      expect(errors).toHaveBeenCalledTimes(2);
      expect(String(errors.mock.calls[1][0])).toContain('must be 32 random bytes');
      expect(JSON.stringify(errors.mock.calls)).not.toContain(short);
    });
  });
});

describe('the guest token, sealed for its claim', () => {
  const secret = Buffer.from(SECRET, 'base64');

  test('opens again for the same claim, and only for it', () => {
    const sealed = sealGuestToken(TOKEN, ACTOR, KEY, secret)!;
    // The shape order_requests_guest_token_cipher_check accepts, without the token in clear.
    expect(sealed).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(sealed.length).toBeLessThanOrEqual(200);
    expect(sealed).not.toContain(TOKEN);
    expect(sealGuestToken(TOKEN, ACTOR, KEY, secret)).not.toBe(sealed); // a new IV each time
    expect(openGuestToken(sealed, ACTOR, KEY, secret)).toBe(TOKEN);
    expect(openGuestToken(sealed, 'user:8', KEY, secret)).toBeNull();
    expect(openGuestToken(sealed, ACTOR, KEY.replace('3f', '4f'), secret)).toBeNull();
    expect(openGuestToken(sealed, ACTOR, KEY, randomBytes(32))).toBeNull();
  });

  test('altered or malformed: nothing', () => {
    const sealed = sealGuestToken(TOKEN, ACTOR, KEY, secret)!;
    const [version, iv, text, tag] = sealed.split('.');
    const flipped = Buffer.from(text, 'base64url');
    flipped[0] ^= 1;
    for (const value of [
      [version, iv, flipped.toString('base64url'), tag].join('.'),
      [version, iv, text, tag.slice(0, 10)].join('.'),
      ['v2', iv, text, tag].join('.'),
      [version, iv, text].join('.'),
      `${sealed}.extra`,
      TOKEN,
      null,
    ]) {
      expect(openGuestToken(value, ACTOR, KEY, secret)).toBeNull();
    }
    expect(sealGuestToken(TOKEN, ACTOR, KEY, null)).toBeNull();
  });
});

describe('startIdempotent', () => {
  test('no header, or a blank one: the request goes on as before, nothing asked', async () => {
    for (const req of [request(), request({ 'Idempotency-Key': '  ' })]) {
      expect(await startIdempotent(req, body, 'orders', actorOf)).toEqual({ claim: null });
    }
    expect(actorOf).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  test('without IDEMPOTENCY_SECRET the header is ignored', async () => {
    delete process.env.IDEMPOTENCY_SECRET;
    expect(await startIdempotent(withKey(), body, 'orders', actorOf)).toEqual({ claim: null });
    expect(rpc).not.toHaveBeenCalled();
  });

  test('a key that is not a UUID v4: 400, before anything else', async () => {
    const { answer } = await startIdempotent(withKey('order-1'), body, 'orders', actorOf, { 'cache-control': 'no-store' });
    expect(answer!.status).toBe(400);
    expect(answer!.headers.get('cache-control')).toBe('no-store');
    expect(await answer!.json()).toEqual({ message: 'The Idempotency-Key header must be a UUID (version 4).', code: 'idempotency_key_invalid' });
    expect(actorOf).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  test('nobody to hold the key (staff, an anonymous caller): ignored', async () => {
    actorOf.mockResolvedValueOnce(null);
    expect(await startIdempotent(withKey(), body, 'orders', actorOf)).toEqual({ claim: null });
    expect(rpc).not.toHaveBeenCalled();
  });

  test('a new key is claimed for the caller, by a hash of the body', async () => {
    rpc.mockResolvedValue({ data: { result: 'claimed' }, error: null });
    const { claim } = await startIdempotent(withKey(KEY.toUpperCase()), body, 'orders', actorOf);
    expect(claim!.key).toBe(KEY);
    expect(rpc).toHaveBeenCalledWith('claim_order_request', {
      p_actor: ACTOR,
      p_key: KEY,
      p_scope: 'orders',
      p_request_hash: requestHash('orders', body),
      p_lock_seconds: 900,
    });
  });

  test('answered before: the same answer, the guest token opened, marked as replayed', async () => {
    const sealed = sealGuestToken(TOKEN, ACTOR, KEY);
    rpc.mockResolvedValue({ data: { result: 'replay', status: 201, response: { orderId: '42' }, guest_token_cipher: sealed }, error: null });
    const { answer } = await startIdempotent(withKey(), body, 'orders', actorOf);
    expect(answer!.status).toBe(201);
    expect(answer!.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await answer!.json()).toEqual({ orderId: '42', guestToken: TOKEN });
    expect(calls).toEqual([]);
  });

  test("a payment's form again, with its headers", async () => {
    const form = { action: 'https://ipg.example.com/checkout', fields: { BASKET_ID: 'BDH-1-ABC' }, reference: 'BDH-1-ABC' };
    rpc.mockResolvedValue({ data: { result: 'replay', status: 200, response: form, guest_token_cipher: null }, error: null });
    const { answer } = await startIdempotent(withKey(), { orderId: 1 }, 'payments_start', actorOf, { 'cache-control': 'no-store' });
    expect(answer!.status).toBe(200);
    expect(answer!.headers.get('cache-control')).toBe('no-store');
    expect(await answer!.json()).toEqual(form);
  });

  test('a token that no longer opens (the secret changed): the order without it, and a log line', async () => {
    rpc.mockResolvedValue({
      data: { result: 'replay', status: 201, response: { orderId: '42' }, guest_token_cipher: sealGuestToken(TOKEN, ACTOR, KEY, randomBytes(32)) },
      error: null,
    });
    const { answer } = await startIdempotent(withKey(), body, 'orders', actorOf);
    expect(await answer!.json()).toEqual({ orderId: '42' });
    expect(String(errors.mock.calls.at(-1)?.[0])).toContain('could not be read');
  });

  test('placed, but its answer was never kept: answered from the order, and kept now', async () => {
    rpc.mockResolvedValue({ data: { result: 'recovered', order_id: 42, guest_token_cipher: sealGuestToken(TOKEN, ACTOR, KEY) }, error: null });
    const { answer } = await startIdempotent(withKey(), body, 'orders', actorOf);
    expect(answer!.status).toBe(201);
    expect(answer!.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await answer!.json()).toEqual({ orderId: '42', guestToken: TOKEN });
    expect(calls).toEqual([
      {
        op: 'update order_requests',
        values: expect.objectContaining({ status: 'done', response_status: 201, response: { orderId: '42' } }),
        filters: [
          ['eq', 'actor', ACTOR],
          ['eq', 'key', KEY],
          ['eq', 'status', 'processing'],
        ],
      },
    ]);
  });

  test('still being worked on: 409; another body: 422; each in its endpoint’s words', async () => {
    rpc.mockResolvedValue({ data: { result: 'in_progress' }, error: null });
    let { answer } = await startIdempotent(withKey(), body, 'orders', actorOf);
    expect(answer!.status).toBe(409);
    expect(await answer!.json()).toEqual({
      message: 'Your order is still being placed. Please wait a few seconds and try again.',
      code: 'idempotency_in_progress',
    });
    ({ answer } = await startIdempotent(withKey(), body, 'payments_start', actorOf));
    expect((await answer!.json()).message).toBe('Your payment is still being started. Please wait a few seconds and try again.');

    rpc.mockResolvedValue({ data: { result: 'mismatch' }, error: null });
    ({ answer } = await startIdempotent(withKey(), body, 'orders', actorOf));
    expect(answer!.status).toBe(422);
    const message = 'Your order details changed since the first try. Please place your order again.';
    expect(await answer!.json()).toEqual({ message, errors: [message], code: 'idempotency_mismatch' });
  });

  test('the claim itself fails: thrown, for the route handler to answer', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'connection refused' } });
    await expect(startIdempotent(withKey(), body, 'orders', actorOf)).rejects.toThrow('the key could not be claimed: connection refused');
  });
});

describe('a claim, settled by what became of the request', () => {
  async function claimed() {
    rpc.mockResolvedValue({ data: { result: 'claimed' }, error: null });
    return (await startIdempotent(withKey(), body, 'orders', actorOf)).claim!;
  }
  const mine: Array<[string, string, unknown]> = [
    ['eq', 'actor', ACTOR],
    ['eq', 'key', KEY],
  ];

  test('answered: the answer kept, its guest token sealed, never in clear', async () => {
    await (await claimed()).complete(201, { orderId: '42', guestToken: TOKEN }, 42);
    expect(calls).toHaveLength(1);
    const [{ op, values, filters }] = calls;
    expect(op).toBe('update order_requests');
    expect(filters).toEqual(mine);
    expect(values).toMatchObject({ status: 'done', response_status: 201, response: { orderId: '42' }, order_id: 42 });
    expect(JSON.stringify(values)).not.toContain(TOKEN);
    expect(openGuestToken(values!.guest_token_cipher, ACTOR, KEY)).toBe(TOKEN);
    expect(values!.completed_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}$/);
  });

  test("a customer's answer has no token to seal", async () => {
    await (await claimed()).complete(201, { orderId: '43' }, 43);
    expect(calls[0].values).toMatchObject({ response: { orderId: '43' }, guest_token_cipher: null });
  });

  test('refused: the key is freed, unless an order was placed for it', async () => {
    await (await claimed()).release();
    expect(calls).toEqual([
      {
        op: 'delete order_requests',
        filters: [...mine, ['eq', 'status', 'processing'], ['is', 'order_id', null]],
      },
    ]);
  });

  test('unknown (a server error): held a minute more, not freed', async () => {
    const before = Date.now();
    await (await claimed()).unsettled();
    const [{ op, values, filters }] = calls;
    expect(op).toBe('update order_requests');
    expect(filters).toEqual([...mine, ['eq', 'status', 'processing']]);
    const until = Date.parse(`${values!.locked_until as string}Z`);
    expect(until - before).toBeGreaterThanOrEqual(59_000);
    expect(until - before).toBeLessThanOrEqual(61_000);
  });

  test('a database error is logged, never thrown: the answer still goes out', async () => {
    const claim = await claimed();
    writeError = { message: 'timeout' };
    await expect(claim.complete(201, { orderId: '44' }, 44)).resolves.toBeUndefined();
    await expect(claim.release()).resolves.toBeUndefined();
    await expect(claim.unsettled()).resolves.toBeUndefined();
    expect(errors).toHaveBeenCalledTimes(3);
  });
});

describe('who holds a key', () => {
  test('an order: a customer by id; a guest by phone; staff and anonymous callers nobody', async () => {
    currentUser.mockResolvedValueOnce({ id: 7 });
    expect(await orderActor(request(), { guest: true, shippingAddress: { phone: '0300 1234567' } })).toBe('user:7');
    currentAdmin.mockResolvedValueOnce({ id: 1 });
    expect(await orderActor(request(), { adminCreated: true })).toBeNull();
    expect(await orderActor(request(), { guest: true, shippingAddress: { phone: '+92 300 1234567' } })).toBe(guestActor('03001234567'));
    expect(await orderActor(request(), { guest: true, shippingAddress: { phone: '042 1234567' } })).toBeNull();
    expect(await orderActor(request(), { guest: 'true', shippingAddress: { phone: '03001234567' } })).toBeNull();
    expect(await orderActor(request(), { shippingAddress: 'nowhere' })).toBeNull();
    expect(await orderActor(request(), null)).toBeNull();
  });

  test("a payment: a customer by id; a guest by their order link's token", async () => {
    currentUser.mockResolvedValueOnce({ id: 7 });
    expect(await paymentActor(request(), { orderId: 1, guestToken: TOKEN })).toBe('user:7');
    expect(await paymentActor(request(), { orderId: 1, guestToken: TOKEN })).toBe(guestTokenActor(TOKEN));
    for (const guestToken of ['short', 42, undefined]) expect(await paymentActor(request(), { orderId: 1, guestToken })).toBeNull();
  });
});

test('the backend reads the key the route handler passed on', () => {
  expect(claimedIdempotencyKey(withKey())).toBe(KEY);
  expect(claimedIdempotencyKey(request())).toBeNull();
  expect(claimedIdempotencyKey(withKey('nope'))).toBeNull();
});

test('the cron deletes claims older than a day', async () => {
  rpc.mockResolvedValue({ data: 3, error: null });
  expect(await expireOrderRequests()).toBe(3);
  expect(rpc).toHaveBeenCalledWith('expire_order_requests');
  rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
  await expect(expireOrderRequests()).rejects.toThrow('old claims could not be deleted: down');
});
