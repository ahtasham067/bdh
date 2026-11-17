import 'server-only';

// The road distance from the shop to a delivery pin, for delivery priced by distance
// (lib/server/backend/delivery.ts): Google's Routes API (computeRoutes), by car, traffic-unaware, asking
// only for the distance, which Google bills as "Compute Routes Essentials" (docs/GOOGLE_MAPS.md;
// two-wheeler routes would bill as Enterprise). GOOGLE_MAPS_SERVER_API_KEY is a server-only key;
// GOOGLE_ROUTES_API_BASE points the test stack at a mock. Google snaps each point to the nearest road
// itself. A failure is reported as such: the caller never turns it into an estimated charge.

export interface Point {
  lat: number;
  lng: number;
}

export type RoadDistance = { ok: true; km: number } | { ok: false; reason: 'not_configured' | 'no_route' | 'failed' };

const DEFAULT_URL = 'https://routes.googleapis.com';
const TIMEOUT_MS = 5_000;
// Roads don't change from one hour to the next: one lookup per shop and pin a day saves the quota.
const CACHE_MS = 24 * 60 * 60 * 1000;
const CACHE_SIZE = 1_000;
// The response holds only what is billed and used: the route's length in metres.
const FIELD_MASK = 'routes.distanceMeters';

const cache = new Map<string, { km: number; expires: number }>();

const apiKey = () => process.env.GOOGLE_MAPS_SERVER_API_KEY?.trim() || '';

export function routesConfigured(): boolean {
  return apiKey() !== '';
}

const key5 = (point: Point) => `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`;
const waypoint = (point: Point) => ({ location: { latLng: { latitude: point.lat, longitude: point.lng } } });

/** Road km (2 decimals) from the shop to the pin, or why there is none. */
export async function roadDistanceKm(from: Point, to: Point): Promise<RoadDistance> {
  const key = apiKey();
  if (!key) return { ok: false, reason: 'not_configured' };

  const cacheKey = `${key5(from)}>${key5(to)}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return { ok: true, km: cached.km };

  const base = (process.env.GOOGLE_ROUTES_API_BASE?.trim() || DEFAULT_URL).replace(/\/+$/, '');
  try {
    const response = await fetch(`${base}/directions/v2:computeRoutes`, {
      method: 'POST',
      headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELD_MASK, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ origin: waypoint(from), destination: waypoint(to), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE' }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    const data = (await response.json().catch(() => null)) as {
      routes?: { distanceMeters?: number }[];
      error?: { code?: number; status?: string; message?: string };
    } | null;
    if (!response.ok) {
      console.error(`Road distance failed: Google Routes ${response.status}`, data?.error?.status ?? '', data?.error?.message ?? '');
      return { ok: false, reason: 'failed' };
    }
    // No route between the points: Google answers without routes ({} or an empty list).
    const route = data?.routes?.[0];
    if (!route) return { ok: false, reason: 'no_route' };
    // A route between two points on the same spot comes back without a distance (JSON leaves 0 out).
    const meters = route.distanceMeters ?? 0;
    if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) return { ok: false, reason: 'failed' };
    const km = Math.round(meters / 10) / 100;
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value as string);
    cache.set(cacheKey, { km, expires: Date.now() + CACHE_MS });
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
