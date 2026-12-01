import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// "Update Leopards cities" (Store → Delivery charges): one call for Leopards' city list, saved whole; a
// failure keeps the saved list (docs/COURIER.md, "Cities"; admins who may change delivery, enforced by
// the backend).
export async function POST(request: NextRequest) {
  return passThrough(request, '/courier/cities/sync');
}
