import 'server-only';
import { after, type NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { autoBookOrder } from '@/lib/server/backend/courier-store';
import { browserContext, conversionsApiEnabled, sendPurchaseEvent, type BrowserContext } from '@/lib/server/meta-capi';
import { queueOrderPush } from '@/lib/server/push';
import { limitRequest, type RateRule } from '@/lib/server/rate-limit';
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

/**
 * For an order just paid (once: only the call that paid it gets "paid"): Meta's server Purchase, the
 * mobile app's pushes (placed, then confirmed: paid means Approved; docs/PUSH.md), and the automatic
 * courier booking (docs/COURIER.md: an Approved order is booked; it never throws).
 */
export function whenPaid(data: unknown, context: BrowserContext): void {
  const result = data as { outcome?: string; orderId?: string | null } | null;
  if (result?.outcome !== 'paid' || !result.orderId) return;
  const orderId = result.orderId;
  // The mobile app's orders get no Purchase (app/api/orders/route.ts), but none gets here: the app takes
  // cash on delivery only and never calls /api/payments. If it ever pays online, orders first need to
  // record that they came from the app: this request is PayFast's or the browser's, without the app's
  // header (docs/PAYMENTS.md).
  if (conversionsApiEnabled()) after(() => sendPurchaseEvent(orderId, context));
  queueOrderPush(orderId, ['placed', 'confirmed']);
  after(() => autoBookOrder(orderId));
}

const NO_STORE = { 'cache-control': 'no-store' };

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
      headers: { 'content-type': 'application/json', authorization: request.headers.get('authorization') ?? '' },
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
    headers: { 'content-type': 'application/json', authorization: request.headers.get('authorization') ?? '' },
    body: JSON.stringify(body),
  });
  const data: unknown = await response.json().catch(() => ({}));
  if (path === '/payments/return' && response.ok) whenPaid(data, browserContext(request));
  return json(data, response.status);
}
