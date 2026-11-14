import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Monthly revenue report (admin only).
export async function GET(request: NextRequest) {
  return passThrough(request, `/revenues${request.nextUrl.search}`);
}
