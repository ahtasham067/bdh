import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// What each courier service would charge for a weight and a city, with the saved rates or the ones being edited.
export async function POST(request: NextRequest) {
  return passThrough(request, '/delivery-charges/preview');
}
