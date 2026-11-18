import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The order's courier booking (docs/COURIER.md): read it, or book the order (staff with the Orders
// section; enforced by the backend).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/shipment`);
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/shipment`);
}
