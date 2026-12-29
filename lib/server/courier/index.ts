import 'server-only';
import { LeopardsProvider, leopardsConfig, leopardsSetup } from './leopards';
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

/**
 * Why no courier is connected, for the admin: Leopards' missing credentials or wrong environment, by
 * variable name only (lib/server/courier/leopards.ts). Null when a courier is connected, or for the mock.
 */
export function courierSetupProblem(env: Record<string, string | undefined> = process.env): string | null {
  if (env.COURIER_PROVIDER?.trim() === 'mock') return null;
  const setup = leopardsSetup(env);
  return setup.ok ? null : setup.message;
}

/** A build that isn't the production site: your computer, or a Vercel preview (VERCEL_ENV is "production" only there). */
export const outsideProduction = (env: Record<string, string | undefined> = process.env) => env.VERCEL_ENV !== 'production';

/**
 * Bookings with this courier from here are test parcels (docs/COURIER.md, "Testing on your computer"):
 * Leopards (staging or live) from a build that isn't the production site. Their special instructions
 * start "TEST ORDER - DO NOT PICK UP - WILL BE CANCELLED".
 */
export function marksTestBookings(provider: CourierProvider | null, env: Record<string, string | undefined> = process.env): boolean {
  return provider?.name === 'leopards' && outsideProduction(env);
}

/**
 * The live Leopards account from a build that isn't the production site: every booking here is a REAL
 * parcel, so the admin shows a warning. The live key lives only in that computer's .env.local.
 */
export function liveLeopardsTest(env: Record<string, string | undefined> = process.env): boolean {
  const provider = courierProvider(env);
  return provider instanceof LeopardsProvider && provider.config.env === 'production' && outsideProduction(env);
}

/**
 * The courier's own tracking page for a parcel ("Open on Leopards" on the admin's order page), from
 * LEOPARDS_TRACKING_URL: an https address holding {cn}, which takes the tracking number. Leopards'
 * document names no such page, so none is assumed: unset (or without {cn}), there is no link.
 */
export function courierTrackingUrl(trackingNumber: string | null | undefined, env: Record<string, string | undefined> = process.env): string | null {
  const template = env.LEOPARDS_TRACKING_URL?.trim();
  if (!template || !trackingNumber || !/^https:\/\/[^\s]+$/.test(template) || !template.includes('{cn}')) return null;
  return template.replace('{cn}', encodeURIComponent(trackingNumber));
}

export const LIVE_TEST_WARNING = 'Live Leopards: bookings here are REAL, cancel test parcels in the portal.';
