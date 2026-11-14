import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The delivery times and days off the admin sets (admins only; the backend checks the role).
export async function GET(request: NextRequest) {
  return passThrough(request, '/schedule');
}

export async function PUT(request: NextRequest) {
  return passThrough(request, '/schedule');
}
