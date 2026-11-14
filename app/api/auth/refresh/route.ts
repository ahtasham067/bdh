import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Exchanges a refresh token for a new session.
export async function POST(request: NextRequest) {
  return passThrough(request, '/auth/refresh');
}
