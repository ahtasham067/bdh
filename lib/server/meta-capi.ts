import 'server-only';
import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { META_PIXEL_ID, purchaseEventId, purchaseParams, type PixelOrder } from '@/lib/meta-pixel';
import { normalizePakistaniMobile } from '@/lib/phone';
import { clientIp } from '@/lib/server/rate-limit';
import { supabaseAdmin } from '@/lib/server/supabase';
import { absoluteUrl } from '@/lib/site';

// Meta's Conversions API: the server's copy of each checkout Purchase, so the ads still learn of an
// order when the browser's Pixel was blocked. It carries the browser event's id (order-<id>), so Meta
// counts the order once. app/api/orders/route.ts sends it after answering (`after()`), for customers'
// and guests' website orders only (never staff's phone orders nor the mobile app's, X-App-Platform), and
// only with META_CAPI_TOKEN set (server-only).
// The customer's email and phone number leave only as SHA-256 hashes, as Meta asks.

/** Meta's Graph API version for the events endpoint; Meta keeps each version for about two years. */
const GRAPH_API_VERSION = 'v26.0';

/** What the customer's browser told the order request, for Meta to match the order to an ad. */
export interface BrowserContext {
  ip: string | null;
  userAgent: string | null;
  /** Meta's cookies on this site: the browser id (_fbp) and the click on an ad (_fbc). */
  fbp: string | null;
  fbc: string | null;
  /** The page the order was placed from (checkout). */
  sourceUrl: string | null;
}

/** The order, as the Purchase needs it, with the contact details Meta matches on. */
export interface CapiOrder extends PixelOrder {
  email: string | null;
  phone: string | null;
}

/** Whether a Purchase is sent at all: a Pixel ID and a Conversions API token. */
export function conversionsApiEnabled(): boolean {
  return META_PIXEL_ID !== '' && Boolean(process.env.META_CAPI_TOKEN?.trim());
}

/** The browser's part of the order request, read before the response (the event goes after it). */
export function browserContext(request: NextRequest): BrowserContext {
  const ip = clientIp(request);
  return {
    ip: ip === 'unknown' ? null : ip,
    userAgent: request.headers.get('user-agent'),
    fbp: request.cookies.get('_fbp')?.value ?? null,
    fbc: request.cookies.get('_fbc')?.value ?? null,
    sourceUrl: request.headers.get('referer'),
  };
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** The Purchase event for the Conversions API: the browser Purchase's id and values, plus who ordered. */
export function purchaseEvent(order: CapiOrder, context: BrowserContext, now = Date.now()) {
  const email = order.email?.trim().toLowerCase();
  const mobile = normalizePakistaniMobile(order.phone);
  return {
    event_name: 'Purchase',
    event_time: Math.floor(now / 1000),
    event_id: purchaseEventId(order.id),
    action_source: 'website',
    event_source_url: context.sourceUrl ?? absoluteUrl('/checkout'),
    user_data: {
      ...(email && { em: [sha256(email)] }),
      // Digits with the country code, as Meta wants them: 03001234567 → 923001234567.
      ...(mobile && { ph: [sha256(`92${mobile.slice(1)}`)] }),
      country: [sha256('pk')],
      ...(context.ip && { client_ip_address: context.ip }),
      ...(context.userAgent && { client_user_agent: context.userAgent }),
      ...(context.fbp && { fbp: context.fbp }),
      ...(context.fbc && { fbc: context.fbc }),
    },
    custom_data: { ...purchaseParams(order), order_id: String(order.id) },
  };
}

interface OrderRow {
  id: number;
  total: number | string | null;
  order_items: { id: number; product_id: number | null; price: number | string | null; quantity: number }[];
  shipping_addresses: { id: number; email: string | null; phone: string | null }[];
}

async function loadOrder(orderId: string): Promise<CapiOrder | null> {
  const { data, error } = await supabaseAdmin()
    .from('orders')
    .select('id, total, order_items(id, product_id, price, quantity), shipping_addresses(id, email, phone)')
    .eq('id', Number(orderId))
    .limit(1);
  if (error) throw new Error(`${error.code} ${error.message}`);
  const row = data?.[0] as OrderRow | undefined;
  if (!row) return null;
  const address = [...row.shipping_addresses].sort((a, b) => a.id - b.id)[0];
  return {
    id: String(row.id),
    total: row.total,
    items: [...row.order_items].sort((a, b) => a.id - b.id).map((item) => ({ id: item.product_id, price: item.price, quantity: item.quantity })),
    email: address?.email ?? null,
    phone: address?.phone ?? null,
  };
}

/**
 * Sends the Purchase of order `orderId` to Meta. Nothing without a token; a failure is logged, never
 * thrown (the order is placed either way). META_CAPI_TEST_EVENT_CODE shows it under Events Manager →
 * Test Events instead, while testing.
 */
export async function sendPurchaseEvent(orderId: string, context: BrowserContext): Promise<void> {
  const token = process.env.META_CAPI_TOKEN?.trim();
  if (!token || !META_PIXEL_ID) return;
  try {
    const order = await loadOrder(orderId);
    if (!order) return;
    const testCode = process.env.META_CAPI_TEST_EVENT_CODE?.trim();
    // The token goes in the body, so it never appears in a logged address.
    const response = await fetch(`https://graph.facebook.com/${GRAPH_API_VERSION}/${META_PIXEL_ID}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [purchaseEvent(order, context)], access_token: token, ...(testCode && { test_event_code: testCode }) }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.error(`Meta Conversions API: Purchase of order ${orderId} refused (${response.status}):`, (await response.text()).slice(0, 500));
    }
  } catch (error) {
    console.error(`Meta Conversions API: Purchase of order ${orderId} not sent:`, error);
  }
}
