import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Brands: anyone may list them; only admins create them (the backend checks the role).
// `?search=` (the header's suggestions, a search naming a brand) is passed on; nothing else is.
export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams.get('search');
  return passThrough(request, search === null ? '/brands' : `/brands?search=${encodeURIComponent(search.slice(0, 100))}`);
}

export async function POST(request: NextRequest) {
  return passThrough(request, '/brands');
}
