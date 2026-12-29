import 'server-only';
import { DEFAULT_PAYMENT_TIMEOUT_MINUTES, ONLINE_METHODS, type OnlineMethodValue } from '@/lib/payments';
import { payfastConfig, PayfastProvider } from './payfast';
import type { PaymentProvider } from './types';

// The payment providers (docs/PAYMENTS.md). One today: PayFast, on when switched on
// (PAYFAST_ENABLED=true) and set up (PAYFAST_ENV, PAYFAST_MERCHANT_ID, PAYFAST_SECURED_KEY; docs/PAYFAST.md).
// Otherwise checkout offers cash on delivery only and every payment route answers that online payment
// is off. PAYFAST_METHODS (card, easypaisa, jazzcash; comma-separated) narrows the ways offered.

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

/**
 * The online ways to pay offered: PAYFAST_METHODS's (by their short name: card, easypaisa, jazzcash),
 * in the checkout's order; all of them when it is unset or names none we know. None while online
 * payment is off.
 */
export function offeredMethods(env: Record<string, string | undefined> = process.env): OnlineMethodValue[] {
  if (!onlinePaymentsEnabled(env)) return [];
  const wanted = new Set(
    (env.PAYFAST_METHODS ?? '')
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean),
  );
  const named = ONLINE_METHODS.filter((entry) => wanted.has(entry.method));
  return (named.length > 0 ? named : ONLINE_METHODS).map((entry) => entry.value);
}

/** Whether a checkout may pay this way now. */
export function methodOffered(value: unknown, env: Record<string, string | undefined> = process.env): value is OnlineMethodValue {
  return (offeredMethods(env) as readonly unknown[]).includes(value);
}
