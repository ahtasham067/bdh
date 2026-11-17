import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The courier's cities, for the booking form (staff with the Orders section; enforced by the backend).
export async function GET(request: NextRequest) {
  return passThrough(request, '/courier/cities');
}
