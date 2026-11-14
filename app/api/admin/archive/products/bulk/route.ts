import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Restores or permanently deletes a selection of archived products (super admin only).
export async function POST(request: NextRequest) {
  return passThrough(request, '/archive/products/bulk');
}
