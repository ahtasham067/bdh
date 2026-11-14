import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The delivery charge and free-delivery threshold; the admin changes the threshold.
export async function GET(request: NextRequest) {
  return passThrough(request, '/settings');
}

export async function PUT(request: NextRequest) {
  return passThrough(request, '/settings');
}
