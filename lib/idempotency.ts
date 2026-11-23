import { createHash } from 'node:crypto';

// Idempotent order placement (the mobile app's contract, milestone M0b): what the route handlers
// (lib/server/idempotency.ts), the backend and the tests share. A request's `Idempotency-Key` header is a
// UUID v4 the app makes once per tap and sends again with every retry of it. Keys belong to a caller (the
// actor), and a request is told apart from another by a hash of what it asks for.

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
/** Set on an answer given again to a retry. */
export const REPLAYED_HEADER = 'Idempotent-Replayed';

/** The endpoints that take a key: POST /api/orders and POST /api/payments/start. */
export type IdempotencyScope = 'orders' | 'payments_start';

export const IDEMPOTENCY_CODES = {
  invalid: 'idempotency_key_invalid',
  inProgress: 'idempotency_in_progress',
  mismatch: 'idempotency_mismatch',
} as const;

export const IDEMPOTENCY_MESSAGES = {
  invalid: 'The Idempotency-Key header must be a UUID (version 4).',
  orders: {
    inProgress: 'Your order is still being placed. Please wait a few seconds and try again.',
    mismatch: 'Your order details changed since the first try. Please place your order again.',
  },
  payments_start: {
    inProgress: 'Your payment is still being started. Please wait a few seconds and try again.',
    mismatch: 'This payment request changed since the first try. Please try again.',
  },
} as const;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The key in lowercase when it is a UUID v4, else null. */
export function parseIdempotencyKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = value.trim();
  return UUID_V4.test(key) ? key.toLowerCase() : null;
}

/** JSON with every object's keys in order, so one body always reads the same whatever order it was sent in. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** What a request asks for, hashed (SHA-256, hex): its endpoint and its body. Headers and tokens are left out. */
export function requestHash(scope: IdempotencyScope, body: unknown): string {
  return sha256(`${scope}\n${canonicalJson(body)}`);
}

/** A customer, by their id. */
export const userActor = (userId: number): string => `user:${userId}`;

/** A guest placing an order, by a hash of their phone (03XXXXXXXXX), never the number itself. */
export const guestActor = (normalizedPhone: string): string => `guest:${sha256(normalizedPhone)}`;

/** A guest paying for an order, by a hash of their order link's token (orders.guest_token_hash). */
export const guestTokenActor = (guestToken: string): string => `guest:${sha256(guestToken)}`;
