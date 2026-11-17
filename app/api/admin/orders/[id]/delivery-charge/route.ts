import { after, NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { sendOrderConfirmation } from '@/lib/server/whatsapp';

// The admin sets the delivery charge of an order placed outside the delivery area (or corrects it);
// the bill is worked out again by the backend (staff with the Orders section; enforced there). The
// customer's WhatsApp confirmation, held back until the bill was known, then goes out (a pending
// customer's or guest's order only; nothing when one was sent already or WhatsApp isn't set up).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const response = await passThrough(request, `/orders/${encodeURIComponent(id)}/delivery-charge`);
  if (response.ok) after(() => sendOrderConfirmation(id).then(() => undefined));
  return response;
}
