import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The free-delivery amount, the minimum order, the opening hours and where pickup orders are collected;
// the admin changes the free-delivery amount and the minimum order.
export async function GET(request: NextRequest) {
  return passThrough(request, '/settings');
}

export async function PUT(request: NextRequest) {
  return passThrough(request, '/settings');
}
