import { NextRequest, NextResponse } from 'next/server';
import { endSession } from '@/lib/server/backend/accounts';
import { bearerToken } from '@/lib/server/backend/auth';

// Logout. With the caller's token, its session ends in Supabase Auth: the refresh token stops working
// at once, and the access token lapses at its expiry (within the hour). The answer is the same either
// way, and the cookie it clears is left from an older admin login.
export async function POST(request: NextRequest) {
  const token = bearerToken(request);
  if (token) await endSession(token).catch(() => false);

  const response = NextResponse.json({ success: true });

  response.cookies.set('admin_token', '', {
    httpOnly: true,
    maxAge: 0,
  });

  return response;
}
