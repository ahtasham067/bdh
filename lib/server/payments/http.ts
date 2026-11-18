import 'server-only';
import { after, type NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { browserContext, conversionsApiEnabled, sendPurchaseEvent, type BrowserContext } from '@/lib/server/meta-capi';
import { limitRequest, type RateRule } from '@/lib/server/rate-limit';

// The payment route handlers (app/api/payments/*): thin, as every handler. They cap the body, count
// requests per address, pass the call to the backend (lib/server/backend/controllers/payments.ts), and
// send Meta's Purchase once an order is paid.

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

/** Meta's server Purchase for an order just paid (once: only the call that paid it gets "paid"). */
export function purchaseWhenPaid(data: unknown, context: BrowserContext): void {
  const result = data as { outcome?: string; orderId?: string | null } | null;
  if (result?.outcome !== 'paid' || !result.orderId || !conversionsApiEnabled()) return;
  const orderId = result.orderId;
  after(() => sendPurchaseEvent(orderId, context));
}

/** A customer's payment call (start, return, status, cancel): rate-limited, the session passed on. */
export async function forwardPaymentCall(request: NextRequest, path: string, rule: RateRule): Promise<Response> {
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
  if (path === '/payments/return' && response.ok) purchaseWhenPaid(data, browserContext(request));
  return json(data, response.status);
}
