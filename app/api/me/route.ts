import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The logged-in customer's profile (the mobile app restores its session with it): `{ user }` as the
// login answers it, or 401.
export async function GET(request: NextRequest) {
  return passThrough(request, '/me');
}
