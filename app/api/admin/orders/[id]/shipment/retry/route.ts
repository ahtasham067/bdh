import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The order's courier booking: try a failed one again (docs/COURIER.md; staff with the Orders section,
// enforced by the backend).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/shipment/retry`);
}
