import type { NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { noticeFields, whenPaid } from '@/lib/server/payments/http';
import { NO_BROWSER } from '@/lib/server/payments/paid';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// PayFast's notice (CHECKOUT_URL, docs/PAYMENTS.md): its fields arrive in the address, a form or JSON.
// Nothing here is trusted: the backend checks the validation hash, then asks PayFast's status API for
// the transaction (basket, amount, success) before an order is paid. Replays change nothing.

async function handle(request: NextRequest): Promise<Response> {
  const limited = await limitRequest(request, RATE_RULES.paymentNotifyIp);
  if (limited) return limited;
  const fields = await noticeFields(request);
  if (!fields) return new Response('Bad request', { status: 400 });
  const response = await backendFetch('/payments/notify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ params: fields }),
  });
  const data: unknown = await response.json().catch(() => null);
  // The server's own Purchase (no browser here: no cookies or address to match on).
  if (response.ok) whenPaid(data, NO_BROWSER);
  return new Response(response.ok ? 'OK' : 'Refused', { status: response.status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export const GET = handle;
export const POST = handle;
