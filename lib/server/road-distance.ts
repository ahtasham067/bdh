import 'server-only';

// The road distance from the shop to a delivery pin, for delivery priced by distance
// (lib/server/backend/delivery.ts): openrouteservice's Directions API (HeiGIT; the free Standard plan,
// 2,000 routes a day, no card) on OpenStreetMap's roads, by car (openrouteservice has no motorbike
// profile). ORS_API_KEY is a server-only key; ORS_BASE_URL points the test stack at a mock.
// A failure is reported as such: the caller never turns it into an estimated charge.

export interface Point {
  lat: number;
  lng: number;
}

export type RoadDistance = { ok: true; km: number } | { ok: false; reason: 'not_configured' | 'no_route' | 'failed' };

const DEFAULT_URL = 'https://api.heigit.org/openrouteservice';
const TIMEOUT_MS = 5_000;
// Roads don't change from one hour to the next: one lookup per shop and pin a day saves the quota.
const CACHE_MS = 24 * 60 * 60 * 1000;
const CACHE_SIZE = 1_000;
// How far (metres) a pin may be from a road: pins on houses, yards and lanes still find their street.
const SNAP_RADIUS_M = 1_000;
// openrouteservice's codes for "no route between these points" (2009) and "no road near this point" (2010).
const NO_ROUTE_CODES = new Set([2009, 2010]);

const cache = new Map<string, { km: number; expires: number }>();

export function routesConfigured(): boolean {
  return Boolean(process.env.ORS_API_KEY?.trim());
}

const key5 = (point: Point) => `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`;

/** Road km (2 decimals) from the shop to the pin, or why there is none. */
export async function roadDistanceKm(from: Point, to: Point): Promise<RoadDistance> {
  const apiKey = process.env.ORS_API_KEY?.trim();
  if (!apiKey) return { ok: false, reason: 'not_configured' };

  const key = `${key5(from)}>${key5(to)}`;
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return { ok: true, km: cached.km };

  const base = (process.env.ORS_BASE_URL?.trim() || DEFAULT_URL).replace(/\/+$/, '');
  try {
    const response = await fetch(`${base}/v2/directions/driving-car`, {
      method: 'POST',
      headers: { Authorization: apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        // openrouteservice takes [longitude, latitude].
        coordinates: [
          [from.lng, from.lat],
          [to.lng, to.lat],
        ],
        radiuses: [SNAP_RADIUS_M, SNAP_RADIUS_M],
        instructions: false,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    const data = (await response.json().catch(() => null)) as {
      routes?: { summary?: { distance?: number } }[];
      error?: { code?: number; message?: string } | string;
    } | null;
    if (!response.ok) {
      const code = typeof data?.error === 'object' ? data.error.code : undefined;
      if (code !== undefined && NO_ROUTE_CODES.has(code)) return { ok: false, reason: 'no_route' };
      console.error(`Road distance failed: openrouteservice ${response.status}`, typeof data?.error === 'object' ? data.error.message : data?.error);
      return { ok: false, reason: 'failed' };
    }
    const meters = data?.routes?.[0]?.summary?.distance;
    // A route between two points on the same spot comes back without a distance: 0 m.
    const distance = data?.routes?.[0] && meters === undefined ? 0 : meters;
    if (typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0) return { ok: false, reason: 'no_route' };
    const km = Math.round(distance / 10) / 100;
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value as string);
    cache.set(key, { km, expires: Date.now() + CACHE_MS });
    return { ok: true, km };
  } catch (error) {
    console.error('Road distance failed:', error instanceof Error ? error.message : error);
    return { ok: false, reason: 'failed' };
  }
}

/** For tests: forget cached routes. */
export function clearRouteCache(): void {
  cache.clear();
}
