import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The admin's "Resend confirmation": sends the order's WhatsApp confirmation again (admins only;
// enforced by the backend) and answers once Meta has.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/whatsapp`);
}
