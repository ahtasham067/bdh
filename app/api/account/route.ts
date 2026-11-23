import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { limitRequest, RATE_RULES } from '@/lib/server/rate-limit';

// "Delete my account" (the mobile app and /account/delete; milestone M0c): the logged-in customer closes
// their own account with their password. Counted with the password changes per address, since each
// request checks a password.
export async function DELETE(request: NextRequest) {
  const limited = await limitRequest(request, RATE_RULES.password);
  if (limited) return limited;
  return passThrough(request, '/account');
}
