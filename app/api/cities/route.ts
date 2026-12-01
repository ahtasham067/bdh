import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The shop's city list, for every address form and the mobile app: the cities Leopards delivers to, from
// its own list (lib/delivery-cities.ts). An order's city must be one of them. Refreshed by "Update Leopards
// cities" and the daily cron, so it may be cached a few minutes; an empty list (delivery not available)
// is never cached, so delivery comes back as soon as the list is saved.
export async function GET(request: NextRequest) {
  const response = await passThrough(request, '/cities');
  if (!response.ok) return response;
  const body = (await response.clone().json()) as { cities?: unknown[] };
  response.headers.set('Cache-Control', Array.isArray(body.cities) && body.cities.length > 0 ? 'public, max-age=300' : 'no-store');
  return response;
}
