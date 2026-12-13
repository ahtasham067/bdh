import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// The mobile app registers its Expo push token (milestone M0d; docs/PUSH.md): with the customer's token
// it follows their orders, and guest orders with their guest tokens. Anyone may call it, so it is counted
// per address (60 an hour, RATE_RULES.pushDevicesIp); the backend checks the rest.
export async function POST(request: NextRequest) {
  const limited = await limitRequest(request, RATE_RULES.pushDevicesIp);
  if (limited) return limited;
  return passThrough(request, '/push/devices');
}
