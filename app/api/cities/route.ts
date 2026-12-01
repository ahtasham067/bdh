import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Pakistan's cities as every address form lists them (lib/pakistan-cities.ts), for the mobile app: an order's
// city must be one of them. The list only changes with a release, so it may be cached for a day.
export async function GET(request: NextRequest) {
  const response = await passThrough(request, '/cities');
  if (response.ok) response.headers.set('Cache-Control', 'public, max-age=86400');
  return response;
}
