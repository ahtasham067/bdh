import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The booked order's tracking number on WhatsApp: send it again ("Resend WhatsApp"; docs/COURIER.md;
// staff with the Orders section, enforced by the backend).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/shipment/whatsapp`);
}
