import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// The /track page's lookup (and the mobile app's): where a parcel is, by its tracking number, or by the
// order number with the phone number the order was placed with. Public, so counted per address (30 every
// 10 minutes, RATE_RULES.trackIp): guessing numbers gets nowhere fast.
export async function POST(request: NextRequest) {
  const limited = await limitRequest(request, RATE_RULES.trackIp);
  if (limited) return limited;
  return passThrough(request, '/track');
}
