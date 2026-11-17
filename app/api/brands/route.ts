import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Brands: anyone may list them; only admins create them (the backend checks the role).
// `?search=` (the header's suggestions, a search naming a brand) and `?category=` (the brands with
// products in one category, for its filter chips) are passed on; nothing else is.
export async function GET(request: NextRequest) {
  const query = new URLSearchParams();
  for (const name of ['search', 'category']) {
    const value = request.nextUrl.searchParams.get(name);
    if (value !== null) query.set(name, value.slice(0, 100));
  }
  const passed = query.toString();
  return passThrough(request, passed ? `/brands?${passed}` : '/brands');
}

export async function POST(request: NextRequest) {
  return passThrough(request, '/brands');
}
