import 'server-only';
import type { NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { browserContext } from '@/lib/server/meta-capi';
import { clientIp, limitRequest, type RateRule } from '@/lib/server/rate-limit';
import { whenPaid } from './paid';
import { CUSTOMER_IP_HEADER, SITE_ORIGIN_HEADER } from './types';
import { IDEMPOTENCY_HEADER } from '@/lib/idempotency';
import { paymentActor, startIdempotent, type IdempotencyClaim } from '@/lib/server/idempotency';
import { rubyToI } from '@/lib/server/rails-compat/integer';

// The payment route handlers (app/api/payments/*): thin, as every handler. They cap the body, count
// requests per address, pass the call to the backend (lib/server/backend/controllers/payments.ts), and
// send Meta's Purchase, the app's pushes and book the courier once an order is paid.

/** The largest body a payment request may carry (a notice's fields, an order id and a token). */
export const MAX_PAYMENT_BODY = 8 * 1024;

const json = (body: unknown, status: number) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

/** The request's JSON object, or null when it is too large, not JSON or not an object. */
export async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_PAYMENT_BODY) return null;
  const text = await request.text();
  if (text.length > MAX_PAYMENT_BODY) return null;
  try {
    const value: unknown = JSON.parse(text || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export { whenPaid } from './paid';

const NO_STORE = { 'cache-control': 'no-store' };

/**
 * The session, the customer's address for PayFast's status API (its customer_ip), and the origin they are
 * on (a Vercel Preview sends PayFast's return there: lib/server/backend/controllers/payments.ts).
 */
function backendHeaders(request: NextRequest): Record<string, string> {
  const ip = clientIp(request);
  return {
    'content-type': 'application/json',
    authorization: request.headers.get('authorization') ?? '',
    [SITE_ORIGIN_HEADER]: request.nextUrl.origin,
    ...(ip !== 'unknown' ? { [CUSTOMER_IP_HEADER]: ip } : {}),
  };
}

/**
 * POST /payments/start with the mobile app's Idempotency-Key (M0b; lib/server/idempotency.ts): the key is
 * claimed before the rate limit, so a retry gets the same form (one payment attempt), counted nowhere.
 */
async function startPaymentOnce(request: NextRequest, rule: RateRule): Promise<Response> {
  const body = await readJsonBody(request);
  if (!body) return json({ message: 'The request could not be read.' }, 400);
  let claim: IdempotencyClaim | null = null;
  try {
    const started = await startIdempotent(request, body, 'payments_start', () => paymentActor(request, body), NO_STORE);
    if (started.answer) return started.answer;
    claim = started.claim;
    const limited = await limitRequest(request, rule);
    if (limited) {
      await claim?.release();
      return limited;
    }
    const response = await backendFetch('/payments/start', {
      method: 'POST',
      headers: backendHeaders(request),
      body: JSON.stringify(body),
    });
    const data: unknown = await response.json().catch(() => ({}));
    if (claim) {
      // Started: kept for retries. Refused, or PayFast unreachable (that attempt is closed): the key is free
      // again. Any other server error: its outcome is unknown, so retries wait a minute.
      if (response.ok) await claim.complete(response.status, (data ?? {}) as Record<string, unknown>, rubyToI(body.orderId) || null);
      else if (response.status < 500 || response.status === 502) await claim.release();
      else await claim.unsettled();
    }
    return json(data, response.status);
  } catch (error) {
    await claim?.unsettled();
    throw error;
  }
}

/** A customer's payment call (start, return, status, cancel): rate-limited, the session passed on. */
export async function forwardPaymentCall(request: NextRequest, path: string, rule: RateRule): Promise<Response> {
  if (path === '/payments/start' && request.headers.has(IDEMPOTENCY_HEADER)) return startPaymentOnce(request, rule);
  const limited = await limitRequest(request, rule);
  if (limited) return limited;
  const body = await readJsonBody(request);
  if (!body) return json({ message: 'The request could not be read.' }, 400);
  const response = await backendFetch(path, {
    method: 'POST',
    headers: backendHeaders(request),
    body: JSON.stringify(body),
  });
  const data: unknown = await response.json().catch(() => ({}));
  if (path === '/payments/return' && response.ok) whenPaid(data, browserContext(request));
  return json(data, response.status);
}
