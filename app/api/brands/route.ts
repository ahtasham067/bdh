import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Brands: anyone may list them; only admins create them (the backend checks the role).
export async function GET(request: NextRequest) {
  return passThrough(request, '/brands');
}

export async function POST(request: NextRequest) {
  return passThrough(request, '/brands');
}
