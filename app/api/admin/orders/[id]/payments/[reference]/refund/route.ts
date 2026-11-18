import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Records a refund made in PayFast's merchant portal on a paid attempt (staff with the Orders section;
// enforced by the backend). No money moves here.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; reference: string }> }) {
  const { id, reference } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/payments/${encodeURIComponent(reference)}/refund`);
}
