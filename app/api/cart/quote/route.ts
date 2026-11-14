import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// Current prices and stock for the cart's lines (the cart page and checkout). A quote at a delivery
// pin may cost a road-distance lookup, so those are counted per address.
export async function POST(request: NextRequest) {
  const body = await request
    .clone()
    .json()
    .catch(() => null);
  if (body?.deliveryLocation) {
    const limited = await limitRequest(request, RATE_RULES.quoteLocationIp);
    if (limited) return limited;
  }
  return passThrough(request, '/cart/quote');
}
