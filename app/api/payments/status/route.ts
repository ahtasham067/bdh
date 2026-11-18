import type { NextRequest } from 'next/server';
import { forwardPaymentCall } from '@/lib/server/payments/http';
import { RATE_RULES } from '@/lib/server/rate-limit';

// Where an order's online payment stands (its customer, or its guest with the token of their link).
export async function POST(request: NextRequest) {
  return forwardPaymentCall(request, '/payments/status', RATE_RULES.paymentIp);
}
