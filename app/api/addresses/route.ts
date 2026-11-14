import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// A customer's saved delivery addresses (their own only; the backend checks the session).
export async function GET(request: NextRequest) {
  return passThrough(request, '/addresses');
}

export async function POST(request: NextRequest) {
  const limited = await limitRequest(request, RATE_RULES.addressesIp);
  if (limited) return limited;
  return passThrough(request, '/addresses');
}
