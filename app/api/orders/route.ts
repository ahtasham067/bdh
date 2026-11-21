import { after, NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { capPerPage } from '@/lib/server/page-size';
import { normalizePakistaniMobile } from '@/lib/phone';
import { browserContext, conversionsApiEnabled, sendPurchaseEvent } from '@/lib/server/meta-capi';
import { hitRate, isRateBlocked, limitRequest, RATE_RULES, tooManyRequests } from '@/lib/server/rate-limit';
import { sendOrderConfirmation, whatsappEnabled } from '@/lib/server/whatsapp';
import { isOnlineMethod } from '@/lib/payments';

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

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // Checkout orders per address and per session, against fake orders holding stock. An admin's
    // manual (phone) orders aren't counted: the backend refuses adminCreated from anyone else.
    if (body?.adminCreated !== true) {
      const token = request.headers.get('Authorization') || '';
      const limited = (await limitRequest(request, RATE_RULES.orderIp)) || (token ? await limitRequest(request, RATE_RULES.orderSession, token) : null);
      if (limited) return limited;
    }
    // Guest orders (no account): fewer per address, and at most a few placed per phone number a day.
    const guest = body?.guest === true;
    const guestPhone = guest ? normalizePakistaniMobile(body?.shippingAddress?.phone) : null;
    if (guest) {
      const limited = await limitRequest(request, RATE_RULES.guestOrderIp);
      if (limited) return limited;
      if (guestPhone && (await isRateBlocked(RATE_RULES.guestOrderPhone, guestPhone))) return tooManyRequests(RATE_RULES.guestOrderPhone);
    }
    const response = await backendFetch(`/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: request.headers.get('Authorization') || '',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const error = await response.json();
      return NextResponse.json(error, { status: response.status });
    }

    const data = await response.json();
    if (guestPhone) await hitRate(RATE_RULES.guestOrderPhone, guestPhone);
    // An order paid online (docs/PAYMENTS.md) is confirmed by its payment: its Purchase goes once PayFast
    // confirms it (app/api/payments/...), and it gets no WhatsApp Confirm / Cancel (it is Approved when paid).
    const online = isOnlineMethod(body?.paymentMethod) && body?.adminCreated !== true;
    // Meta's server copy of the Purchase, after answering: checkout orders only, not staff's phone orders.
    if (!online && conversionsApiEnabled() && body?.adminCreated !== true && data?.orderId) {
      const context = browserContext(request);
      after(() => sendPurchaseEvent(String(data.orderId), context));
    }
    // The customer confirms the order on WhatsApp (lib/server/whatsapp.ts): checkout orders only, never
    // staff's phone orders (placed as Approved).
    if (!online && whatsappEnabled() && body?.adminCreated !== true && data?.orderId) {
      after(() => sendOrderConfirmation(String(data.orderId)));
    }
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    return NextResponse.json({ message: 'An error occurred while creating the order' }, { status: 500 });
  }
}
