import type { NextRequest } from 'next/server';
import { forwardPaymentCall } from '@/lib/server/payments/http';
import { RATE_RULES } from '@/lib/server/rate-limit';

// The customer back from PayFast: the result page sends what PayFast added to its address; the server
// confirms it with PayFast's status API before anything is paid (docs/PAYMENTS.md).
export async function POST(request: NextRequest) {
  return forwardPaymentCall(request, '/payments/return', RATE_RULES.paymentIp);
}
