import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Whether the shop takes orders today and the delivery times on offer, worked out on the server's
// clock in the shop's timezone. Never cached: it changes through the day.
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return passThrough(request, '/ordering');
}
