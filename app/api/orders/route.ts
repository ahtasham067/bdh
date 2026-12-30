import { after, NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { capPerPage } from '@/lib/server/page-size';
import { normalizePakistaniMobile } from '@/lib/phone';
import { browserContext, conversionsApiEnabled, sendPurchaseEvent } from '@/lib/server/meta-capi';
import { isAppRequest } from '@/lib/server/app-request-log';
import { hitRate, isRateBlocked, limitRequest, RATE_RULES, tooManyRequests } from '@/lib/server/rate-limit';
import { sendOrderConfirmation, whatsappEnabled } from '@/lib/server/whatsapp';
import { queueOrderPush } from '@/lib/server/push';
import { isOnlineMethod } from '@/lib/payments';
import { recordAppOrder } from '@/lib/server/payments/app';
import { IDEMPOTENCY_HEADER } from '@/lib/idempotency';
import { orderActor, startIdempotent, type IdempotencyClaim } from '@/lib/server/idempotency';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    // Build query parameters
    const params = new URLSearchParams();

    if (searchParams.get('userId')) {
      params.append('userId', searchParams.get('userId')!);
    }

    if (searchParams.get('status')) {
      params.append('status', searchParams.get('status')!);
    }

    if (searchParams.get('paymentStatus')) {
      params.append('paymentStatus', searchParams.get('paymentStatus')!);
    }

    if (searchParams.get('deliveryCharge')) {
      params.append('deliveryCharge', searchParams.get('deliveryCharge')!);
    }

    if (searchParams.get('startDate')) {
      params.append('startDate', searchParams.get('startDate')!);
    }

    if (searchParams.get('endDate')) {
      params.append('endDate', searchParams.get('endDate')!);
    }

    if (searchParams.get('page')) {
      params.append('page', searchParams.get('page')!);
    }

    if (searchParams.get('perPage')) {
      params.append('perPage', searchParams.get('perPage')!);
    }

    // Without an admin token a page holds at most 100 orders (lib/server/page-size.ts).
    await capPerPage(request, params);

    const url = `/orders${params.toString() ? `?${params.toString()}` : ''}`;

    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');

    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    };

    if (authHeader) {
      headers['Authorization'] = authHeader;
    }

    const response = await backendFetch(url, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      return NextResponse.json({ message: 'Failed to fetch orders' }, { status: response.status });
    }

    const data = await response.json();
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json({ message: 'An error occurred while fetching orders' }, { status: 500 });
  }
}

/** Refused before the backend (a rate limit): nothing was placed, so a claimed key is free again. */
async function refused(claim: IdempotencyClaim | null, response: Response): Promise<Response> {
  await claim?.release();
  return response;
}

export async function POST(request: NextRequest) {
  // The request's Idempotency-Key, once claimed (lib/server/idempotency.ts): settled by the outcome.
  let claim: IdempotencyClaim | null = null;
  try {
    const body = await request.json();
    // A retry of the mobile app's tap (its Idempotency-Key, M0b) is answered before anything is counted:
    // the first answer again, or why not. Without the header nothing changes.
    const started = await startIdempotent(request, body, 'orders', () => orderActor(request, body));
    if (started.answer) return started.answer;
    claim = started.claim;
    // Checkout orders per address and per session, against fake orders holding stock. An admin's
    // manual (phone) orders aren't counted: the backend refuses adminCreated from anyone else.
    if (body?.adminCreated !== true) {
      const token = request.headers.get('Authorization') || '';
      const limited = (await limitRequest(request, RATE_RULES.orderIp)) || (token ? await limitRequest(request, RATE_RULES.orderSession, token) : null);
      if (limited) return refused(claim, limited);
    }
    // Guest orders (no account): fewer per address, and at most a few placed per phone number a day.
    const guest = body?.guest === true;
    const guestPhone = guest ? normalizePakistaniMobile(body?.shippingAddress?.phone) : null;
    if (guest) {
      const limited = await limitRequest(request, RATE_RULES.guestOrderIp);
      if (limited) return refused(claim, limited);
      if (guestPhone && (await isRateBlocked(RATE_RULES.guestOrderPhone, guestPhone))) return refused(claim, tooManyRequests(RATE_RULES.guestOrderPhone));
    }
    const response = await backendFetch(`/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: request.headers.get('Authorization') || '',
        // The claimed key: the backend records the order on its claim in the same transaction.
        ...(claim && { [IDEMPOTENCY_HEADER]: claim.key }),
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.json();
      // Refused (4xx): no order, and the key is free again. A server error's outcome is unknown.
      if (claim) await (response.status < 500 ? claim.release() : claim.unsettled());
      return NextResponse.json(error, { status: response.status });
    }

    const data = await response.json();
    // Kept for a day: a retry with this key gets this answer again, and nothing below runs twice.
    await claim?.complete(201, data, Number(data?.orderId) || null);
    if (guestPhone) await hitRate(RATE_RULES.guestOrderPhone, guestPhone);
    // An order paid online (docs/PAYMENTS.md) is confirmed by its payment: its Purchase goes once PayFast
    // confirms it (app/api/payments/...), and it gets no WhatsApp Confirm / Cancel (it is Approved when paid).
    const online = isOnlineMethod(body?.paymentMethod) && body?.adminCreated !== true;
    // The app's: marked before it can be paid, so that no Purchase is sent then either (lib/server/payments/app.ts).
    if (online && data?.orderId && isAppRequest(request.headers)) await recordAppOrder(String(data.orderId));
    // Meta's server copy of the Purchase, after answering: the website's checkout orders only, not staff's
    // phone orders, and not the mobile app's (`X-App-Platform`): the app does no tracking (no Meta events,
    // no tracking prompt; docs/APP/DATA_AND_SECURITY.md "Privacy"), and the Pixel never runs in it.
    if (!online && conversionsApiEnabled() && body?.adminCreated !== true && data?.orderId && !isAppRequest(request.headers)) {
      const context = browserContext(request);
      after(() => sendPurchaseEvent(String(data.orderId), context));
    }
    // The customer confirms the order on WhatsApp (lib/server/whatsapp.ts): checkout orders only, never
    // staff's phone orders (placed as Approved).
    if (!online && whatsappEnabled() && body?.adminCreated !== true && data?.orderId) {
      after(() => sendOrderConfirmation(String(data.orderId)));
    }
    // The mobile app's "placed" push (lib/server/push.ts, docs/PUSH.md): a cash on delivery checkout order
    // now; an online one once paid (lib/server/payments/http.ts); never staff's phone orders.
    if (!online && body?.adminCreated !== true && data?.orderId) queueOrderPush(String(data.orderId), ['placed']);
    // Not booked with the courier yet: an order is booked once it is Approved (docs/COURIER.md: confirmed on
    // WhatsApp, paid online, or approved by staff); staff's phone orders, placed Approved, are booked from
    // their page ("Book on Leopards").
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    // The order may or may not have been placed: retries wait a minute (lib/server/idempotency.ts).
    await claim?.unsettled();
    return NextResponse.json({ message: 'An error occurred while creating the order' }, { status: 500 });
  }
}
