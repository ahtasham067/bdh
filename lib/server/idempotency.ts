import 'server-only';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import {
  guestActor,
  guestTokenActor,
  IDEMPOTENCY_CODES,
  IDEMPOTENCY_HEADER,
  IDEMPOTENCY_MESSAGES,
  parseIdempotencyKey,
  REPLAYED_HEADER,
  requestHash,
  userActor,
  type IdempotencyScope,
} from '@/lib/idempotency';
import { normalizePakistaniMobile } from '@/lib/phone';
import { Authentication } from '@/lib/server/backend/auth';
import { GUEST_TOKEN_PATTERN } from '@/lib/server/backend/guest-token';
import { supabaseAdmin } from '@/lib/server/supabase';

// Idempotent order placement (the mobile app's contract, milestone M0b). POST /api/orders and POST
// /api/payments/start take an `Idempotency-Key` header, and their route handlers claim it here before
// their rate limit and the backend call, in public.order_requests (20261123000002):
//   - the same key and body, answered before: that answer again (Idempotent-Replayed: true), counted
//     nowhere, with no second order, payment attempt or WhatsApp message;
//   - the same key still being worked on: 409 idempotency_in_progress;
//   - the same key with another body: 422 idempotency_mismatch; a key that isn't a UUID v4: 400.
// Answers are kept for a day; a guest's token only encrypted (AES-256-GCM, a key derived from
// IDEMPOTENCY_SECRET, bound to its claim). The backend records an order on its claim in the same
// transaction (create_order_for_request), so a retry finds it even when the first answer was lost.
// Without the header, or without IDEMPOTENCY_SECRET (logged once), requests go on exactly as before.

/** How long a claim holds while its request runs: longer than any function may run. */
const LOCK_SECONDS = 15 * 60;
/** After a server error (the outcome unknown): retries wait this long, then run again if no order was placed. */
const UNSETTLED_LOCK_SECONDS = 60;
const KEY_INFO = 'bdh order_requests guest token v1';

const warned = new Set<string>();
function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.error(`[idempotency] ${message}`);
}

/**
 * The 32 bytes of IDEMPOTENCY_SECRET (base64 or base64url), or null when it is unset or isn't 32 bytes
 * (said once in the log, by name only).
 */
export function idempotencySecret(env: Record<string, string | undefined> = process.env): Buffer | null {
  const value = env.IDEMPOTENCY_SECRET?.trim() ?? '';
  if (!value) {
    warnOnce('IDEMPOTENCY_SECRET is not set: Idempotency-Key headers are ignored.');
    return null;
  }
  const bytes = /^[A-Za-z0-9+/_-]{43}=?$/.test(value) ? Buffer.from(value.replace(/=$/, '').replace(/\+/g, '-').replace(/\//g, '_'), 'base64url') : null;
  if (bytes?.length !== 32) {
    warnOnce('IDEMPOTENCY_SECRET must be 32 random bytes in base64 (openssl rand -base64 32): Idempotency-Key headers are ignored.');
    return null;
  }
  return bytes;
}

const sealingKey = (secret: Buffer) => Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(0), KEY_INFO, 32));
const claimData = (actor: string, key: string) => Buffer.from(`${actor}\n${key}`);

/** A guest's token, encrypted for one claim (`v1.<iv>.<ciphertext>.<tag>`, base64url); null without the secret. */
export function sealGuestToken(token: string, actor: string, key: string, secret: Buffer | null = idempotencySecret()): string | null {
  if (!secret) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', sealingKey(secret), iv, { authTagLength: 16 });
  cipher.setAAD(claimData(actor, key));
  const sealed = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), sealed.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
}

/** The token back, or null when it can't be read (another secret, altered, or another claim's). */
export function openGuestToken(sealed: unknown, actor: string, key: string, secret: Buffer | null = idempotencySecret()): string | null {
  if (!secret || typeof sealed !== 'string') return null;
  const [version, iv, body, tag, ...rest] = sealed.split('.');
  if (version !== 'v1' || !iv || !body || !tag || rest.length > 0) return null;
  try {
    const nonce = Buffer.from(iv, 'base64url');
    const check = Buffer.from(tag, 'base64url');
    if (nonce.length !== 12 || check.length !== 16) return null;
    const decipher = createDecipheriv('aes-256-gcm', sealingKey(secret), nonce, { authTagLength: 16 });
    decipher.setAAD(claimData(actor, key));
    decipher.setAuthTag(check);
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** A claimed key: what became of the request decides what is kept. None of these throws. */
export interface IdempotencyClaim {
  readonly key: string;
  /** Answered (2xx): kept for retries, a guest token sealed. */
  complete(status: number, body: Record<string, unknown>, orderId?: number | null): Promise<void>;
  /** Refused or rate-limited (nothing was done): the key is free again. */
  release(): Promise<void>;
  /** A server error (the outcome unknown): retries wait a minute, then run again unless an order was placed. */
  unsettled(): Promise<void>;
}

const requests = () => supabaseAdmin().from('order_requests');
const utc = (ms = Date.now()) => new Date(ms).toISOString().replace('Z', '');

async function quietly(what: string, run: () => PromiseLike<{ error: { message: string } | null }>): Promise<void> {
  try {
    const { error } = await run();
    if (error) console.error(`[idempotency] ${what}: ${error.message}`);
  } catch (error) {
    console.error(`[idempotency] ${what}:`, error);
  }
}

function claimFor(actor: string, key: string, secret: Buffer): IdempotencyClaim {
  return {
    key,
    complete: (status, body, orderId = null) => {
      const { guestToken, ...answer } = body;
      const sealed = typeof guestToken === 'string' ? sealGuestToken(guestToken, actor, key, secret) : null;
      return quietly('an answer could not be kept', () =>
        requests()
          .update({ status: 'done', response_status: status, response: answer, guest_token_cipher: sealed, order_id: orderId, completed_at: utc() })
          .eq('actor', actor)
          .eq('key', key),
      );
    },
    release: () =>
      quietly('a key could not be released', () => requests().delete().eq('actor', actor).eq('key', key).eq('status', 'processing').is('order_id', null)),
    unsettled: () =>
      quietly('a key could not be set to wait', () =>
        requests()
          .update({ locked_until: utc(Date.now() + UNSETTLED_LOCK_SECONDS * 1000) })
          .eq('actor', actor)
          .eq('key', key)
          .eq('status', 'processing'),
      ),
  };
}

type ClaimResult =
  | { result: 'claimed' | 'in_progress' | 'mismatch' }
  | { result: 'replay'; status: number; response: Record<string, unknown>; guest_token_cipher: string | null }
  | { result: 'recovered'; order_id: number; guest_token_cipher: string | null };

/** An answer given again: the kept body, with the guest token opened. */
function replayed(
  status: number,
  response: Record<string, unknown>,
  sealed: string | null,
  claim: { actor: string; key: string; secret: Buffer },
  headers: HeadersInit,
) {
  const body: Record<string, unknown> = { ...response };
  if (sealed) {
    const token = openGuestToken(sealed, claim.actor, claim.key, claim.secret);
    if (token) body.guestToken = token;
    else console.error('[idempotency] a guest token kept for a retry could not be read (was IDEMPOTENCY_SECRET changed?)');
  }
  return Response.json(body, { status, headers: { ...headers, [REPLAYED_HEADER]: 'true' } });
}

/** What startIdempotent decided: an answer to give instead, or go on (with the claim, if any). */
export type IdempotencyStart = { answer: Response; claim?: undefined } | { answer?: undefined; claim: IdempotencyClaim | null };

/**
 * Before a request's rate limit and backend call: claims its Idempotency-Key for its caller (`actorOf`).
 * No key, no IDEMPOTENCY_SECRET or no caller to hold it: `claim` is null and the request goes on as
 * before. Otherwise the claim to settle once answered, or the `answer` to give instead.
 */
export async function startIdempotent(
  request: Request,
  body: unknown,
  scope: IdempotencyScope,
  actorOf: () => Promise<string | null>,
  headers: HeadersInit = {},
): Promise<IdempotencyStart> {
  const raw = request.headers.get(IDEMPOTENCY_HEADER);
  if (raw === null || raw.trim() === '') return { claim: null };
  const secret = idempotencySecret();
  if (!secret) return { claim: null };
  const key = parseIdempotencyKey(raw);
  if (!key) return { answer: Response.json({ message: IDEMPOTENCY_MESSAGES.invalid, code: IDEMPOTENCY_CODES.invalid }, { status: 400, headers }) };
  const actor = await actorOf();
  if (!actor) return { claim: null };

  const { data, error } = await supabaseAdmin().rpc('claim_order_request', {
    p_actor: actor,
    p_key: key,
    p_scope: scope,
    p_request_hash: requestHash(scope, body),
    p_lock_seconds: LOCK_SECONDS,
  });
  if (error) throw new Error(`[idempotency] the key could not be claimed: ${error.message}`);
  const claimed = data as ClaimResult;
  const messages = IDEMPOTENCY_MESSAGES[scope];
  switch (claimed.result) {
    case 'claimed':
      return { claim: claimFor(actor, key, secret) };
    case 'replay':
      return { answer: replayed(claimed.status, claimed.response, claimed.guest_token_cipher, { actor, key, secret }, headers) };
    case 'recovered': {
      // Placed, but its answer never got kept (the request that placed it stopped): kept now.
      const response = { orderId: String(claimed.order_id) };
      await quietly('a recovered answer could not be kept', () =>
        requests().update({ status: 'done', response_status: 201, response, completed_at: utc() }).eq('actor', actor).eq('key', key).eq('status', 'processing'),
      );
      return { answer: replayed(201, response, claimed.guest_token_cipher, { actor, key, secret }, headers) };
    }
    case 'in_progress':
      return { answer: Response.json({ message: messages.inProgress, code: IDEMPOTENCY_CODES.inProgress }, { status: 409, headers }) };
    case 'mismatch':
      return { answer: Response.json({ message: messages.mismatch, errors: [messages.mismatch], code: IDEMPOTENCY_CODES.mismatch }, { status: 422, headers }) };
  }
}

/**
 * Who places an order: a customer (by id) or a guest (by phone), as the backend tells them apart. Staff
 * (phone orders), anyone without a session who isn't a guest, and a guest without a valid mobile: none.
 */
export async function orderActor(request: Request, body: unknown): Promise<string | null> {
  const auth = new Authentication(request);
  const user = await auth.currentUser();
  if (user) return userActor(user.id);
  if (await auth.currentAdmin()) return null;
  const order = body as { guest?: unknown; shippingAddress?: { phone?: unknown } } | null;
  if (order?.guest !== true) return null;
  const phone = normalizePakistaniMobile(order.shippingAddress?.phone);
  return phone ? guestActor(phone) : null;
}

/** Who starts a payment: a customer (by id) or a guest (by their order link's token, which the body carries). */
export async function paymentActor(request: Request, body: Record<string, unknown>): Promise<string | null> {
  const user = await new Authentication(request).currentUser();
  if (user) return userActor(user.id);
  const token = body.guestToken;
  return typeof token === 'string' && GUEST_TOKEN_PATTERN.test(token) ? guestTokenActor(token) : null;
}

/** In the backend: the key the route handler claimed and passed on (the header is there only then). */
export function claimedIdempotencyKey(request: Request): string | null {
  return parseIdempotencyKey(request.headers.get(IDEMPOTENCY_HEADER));
}

/** The daily cron: claims older than a day deleted, with what they kept. How many. */
export async function expireOrderRequests(): Promise<number> {
  const { data, error } = await supabaseAdmin().rpc('expire_order_requests');
  if (error) throw new Error(`[idempotency] old claims could not be deleted: ${error.message}`);
  return Number(data ?? 0);
}
