import type { NextRequest } from 'next/server';
import { forwardPaymentCall } from '@/lib/server/payments/http';
import { RATE_RULES } from '@/lib/server/rate-limit';

// A new payment attempt for an order awaiting payment: the form for PayFast's hosted page (docs/PAYMENTS.md).
export async function POST(request: NextRequest) {
  return forwardPaymentCall(request, '/payments/start', RATE_RULES.paymentIp);
}
