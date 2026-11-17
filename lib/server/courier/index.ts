import 'server-only';
import { LeopardsProvider, leopardsConfig } from './leopards';
import { MockCourier } from './mock';
import type { CourierProvider } from './types';

// The courier the shop books with (docs/COURIER.md): Leopards when LEOPARDS_API_KEY,
// LEOPARDS_API_PASSWORD and LEOPARDS_ENV are set; the mock with COURIER_PROVIDER=mock (the test stack,
// local work; never on Vercel production); otherwise none, and the admin's order page says so.

export * from './types';

export function courierProvider(env: Record<string, string | undefined> = process.env): CourierProvider | null {
  if (env.COURIER_PROVIDER?.trim() === 'mock') return env.VERCEL_ENV === 'production' ? null : new MockCourier();
  const config = leopardsConfig(env);
  return config ? new LeopardsProvider(config) : null;
}

export const courierEnabled = (env: Record<string, string | undefined> = process.env) => courierProvider(env) !== null;
