import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Store → Delivery charges: the courier's rate card, the origin city, the default weight and the
// free-delivery amount (admins with the Delivery right; the backend checks).
export async function GET(request: NextRequest) {
  return passThrough(request, '/delivery-charges');
}

export async function PUT(request: NextRequest) {
  return passThrough(request, '/delivery-charges');
}
