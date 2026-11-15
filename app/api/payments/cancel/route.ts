import type { NextRequest } from 'next/server';
import { forwardPaymentCall } from '@/lib/server/payments/http';
import { RATE_RULES } from '@/lib/server/rate-limit';

// The customer won't pay online: the order is cancelled and its stock goes back.
export async function POST(request: NextRequest) {
  return forwardPaymentCall(request, '/payments/cancel', RATE_RULES.paymentIp);
}
