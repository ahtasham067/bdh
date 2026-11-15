import 'server-only';
import { DEFAULT_PAYMENT_TIMEOUT_MINUTES } from '@/lib/payments';
import { payfastConfig, PayfastProvider } from './payfast';
import type { PaymentProvider } from './types';

// The payment providers (docs/PAYMENTS.md). One today: PayFast, on when its keys are set
// (PAYFAST_MODE, PAYFAST_MERCHANT_ID, PAYFAST_SECURED_KEY). Without them, checkout offers cash on
// delivery only and every payment route answers that online payment is off.

export type { PaymentProvider } from './types';

/** The provider, or null when online payment is off (no keys, or keys of the wrong mode here). */
export function paymentProvider(env: Record<string, string | undefined> = process.env): PaymentProvider | null {
  const config = payfastConfig(env);
  return config ? new PayfastProvider(config) : null;
}

export function onlinePaymentsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return paymentProvider(env) !== null;
}

/** How long an online order waits for its payment (PAYMENT_TIMEOUT_MINUTES, 10 to 240; default 30). */
export function paymentTimeoutMinutes(env: Record<string, string | undefined> = process.env): number {
  const minutes = Number(env.PAYMENT_TIMEOUT_MINUTES);
  return Number.isInteger(minutes) && minutes >= 10 && minutes <= 240 ? minutes : DEFAULT_PAYMENT_TIMEOUT_MINUTES;
}
