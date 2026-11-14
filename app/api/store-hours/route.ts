import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The shop's opening hours: anyone may read them; only admins change them (the backend checks the role).
export async function GET(request: NextRequest) {
  return passThrough(request, '/store-hours');
}

export async function PUT(request: NextRequest) {
  return passThrough(request, '/store-hours');
}
