import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Archived (deleted) products: the super admin's Deleted items.
export async function GET(request: NextRequest) {
  return passThrough(request, `/archive/products${request.nextUrl.search}`);
}
