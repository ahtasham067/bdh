import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The admin sets the delivery charge of an order placed outside the delivery area (or corrects it);
// the bill is worked out again by the backend (staff with the Orders section; enforced there).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/delivery-charge`);
}
