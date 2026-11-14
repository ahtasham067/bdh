import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// Removes one of the customer's saved addresses (their own only; the backend checks).
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await limitRequest(request, RATE_RULES.addressesIp);
  if (limited) return limited;
  return passThrough(request, `/addresses/${encodeURIComponent((await params).id)}`);
}
