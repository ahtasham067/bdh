import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Brands: anyone may list them (`?category=` for those in one category); only admins create them
// (the backend checks the role).
export async function GET(request: NextRequest) {
  return passThrough(request, `/brands${request.nextUrl.search}`);
}

export async function POST(request: NextRequest) {
  return passThrough(request, '/brands');
}
