import type { NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { MAX_PAYMENT_BODY, purchaseWhenPaid } from '@/lib/server/payments/http';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// PayFast's notice (CHECKOUT_URL, docs/PAYMENTS.md): its fields arrive in the address, a form or JSON.
// Nothing here is trusted: the backend checks the validation hash, then asks PayFast's status API for
// the transaction (basket, amount, success) before an order is paid. Replays change nothing.

async function noticeFields(request: NextRequest): Promise<Record<string, string> | null> {
  const fields: Record<string, string> = Object.fromEntries(request.nextUrl.searchParams);
  if (request.method === 'POST') {
    if (Number(request.headers.get('content-length') ?? 0) > MAX_PAYMENT_BODY) return null;
    const text = await request.text();
    if (text.length > MAX_PAYMENT_BODY) return null;
    const type = request.headers.get('content-type') ?? '';
    if (type.includes('application/json')) {
      try {
        const value: unknown = JSON.parse(text || '{}');
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) if (typeof entry === 'string') fields[key] = entry;
      } catch {
        return null;
      }
    } else {
      for (const [key, entry] of new URLSearchParams(text)) fields[key] = entry;
    }
  }
  return fields;
}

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
  if (response.ok) purchaseWhenPaid(data, { ip: null, userAgent: null, fbp: null, fbc: null, sourceUrl: null });
  return new Response(response.ok ? 'OK' : 'Refused', { status: response.status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export const GET = handle;
export const POST = handle;
