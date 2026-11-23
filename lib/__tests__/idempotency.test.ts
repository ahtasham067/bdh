import { createHash } from 'node:crypto';
import {
  canonicalJson,
  guestActor,
  guestTokenActor,
  IDEMPOTENCY_CODES,
  IDEMPOTENCY_HEADER,
  parseIdempotencyKey,
  REPLAYED_HEADER,
  requestHash,
  userActor,
} from '../idempotency';

const KEY = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b'; // a test Idempotency-Key, not a secret: gitleaks:allow

describe('parseIdempotencyKey', () => {
  test('a UUID v4, in lowercase and without spaces', () => {
    expect(parseIdempotencyKey(KEY)).toBe(KEY);
    expect(parseIdempotencyKey(` ${KEY.toUpperCase()} `)).toBe(KEY);
  });

  test('anything else is no key', () => {
    for (const value of [
      '',
      'abc',
      '3f2b8c1e9a4d4e6f8b7a1c2d3e4f5a6b', // no dashes
      '3f2b8c1e-9a4d-1e6f-8b7a-1c2d3e4f5a6b', // version 1
      '3f2b8c1e-9a4d-4e6f-cb7a-1c2d3e4f5a6b', // not the RFC variant
      `${KEY}, ${KEY}`, // the header sent twice
      `{${KEY}}`,
      null,
      undefined,
      42,
    ]) {
      expect(parseIdempotencyKey(value)).toBeNull();
    }
  });
});

describe('canonicalJson and requestHash', () => {
  const body = { items: [{ id: 1, quantity: 2 }, { id: 3 }], shippingAddress: { phone: '0300 1234567', name: 'Ali' }, guest: true };

  test('the same body reads the same whatever its key order; arrays keep theirs', () => {
    const reordered = { guest: true, shippingAddress: { name: 'Ali', phone: '0300 1234567' }, items: [{ quantity: 2, id: 1 }, { id: 3 }] };
    expect(canonicalJson(reordered)).toBe(canonicalJson(body));
    expect(canonicalJson(body)).toBe('{"guest":true,"items":[{"id":1,"quantity":2},{"id":3}],"shippingAddress":{"name":"Ali","phone":"0300 1234567"}}');
    expect(canonicalJson({ items: [{ id: 3 }, { id: 1, quantity: 2 }] })).not.toBe(canonicalJson({ items: body.items }));
    expect(canonicalJson({ a: undefined, b: null, c: 'ق' })).toBe('{"b":null,"c":"ق"}');
    expect(canonicalJson([undefined, 1.5, 'x'])).toBe('[null,1.5,"x"]');
  });

  test('a SHA-256 of the endpoint and the body: one changed value or another endpoint is another request', () => {
    const hash = requestHash('orders', body);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(requestHash('orders', JSON.parse(JSON.stringify(body)))).toBe(hash);
    expect(requestHash('orders', { ...body, guest: false })).not.toBe(hash);
    expect(requestHash('payments_start', body)).not.toBe(hash);
  });
});

test('actors: a customer by id, a guest by a hash, never the phone or token itself', () => {
  expect(userActor(12)).toBe('user:12');
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');
  expect(guestActor('03001234567')).toBe(`guest:${sha('03001234567')}`);
  expect(guestActor('03001234567')).not.toContain('3001234567');
  expect(guestTokenActor('t'.repeat(43))).toBe(`guest:${sha('t'.repeat(43))}`);
  // The shapes the table accepts (order_requests_actor_check).
  for (const actor of [userActor(12), guestActor('03001234567')]) expect(actor).toMatch(/^(user:[1-9][0-9]{0,18}|guest:[0-9a-f]{64})$/);
});

test('the header names and error codes the app reads', () => {
  expect(IDEMPOTENCY_HEADER).toBe('Idempotency-Key');
  expect(REPLAYED_HEADER).toBe('Idempotent-Replayed');
  expect(IDEMPOTENCY_CODES).toEqual({ invalid: 'idempotency_key_invalid', inProgress: 'idempotency_in_progress', mismatch: 'idempotency_mismatch' });
});
