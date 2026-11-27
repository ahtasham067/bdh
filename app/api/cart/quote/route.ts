import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Current prices and stock for the cart's lines and the delivery charge for a city or a pickup (the
// cart page, checkout and the manual order page). Priced from the database alone, so not rate-limited.
export async function POST(request: NextRequest) {
  return passThrough(request, '/cart/quote');
}
