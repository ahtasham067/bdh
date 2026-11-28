import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Automatic courier booking and Leopards' shipment type names (docs/COURIER.md; admins who may change
// delivery, enforced by the backend).
export async function GET(request: NextRequest) {
  return passThrough(request, '/courier/settings');
}

export async function PUT(request: NextRequest) {
  return passThrough(request, '/courier/settings');
}
