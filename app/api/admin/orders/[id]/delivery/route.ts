import { after, NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';
import { sendOrderConfirmation } from '@/lib/server/whatsapp';

// Staff change an order to a pickup from the shop or a delivery (to a city and address); the backend
// works the charge and the bill out again (staff with the Orders section; enforced there). A WhatsApp
// confirmation still held back for its bill then goes out, as after setting the charge.
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const response = await passThrough(request, `/orders/${encodeURIComponent(id)}/delivery`);
  if (response.ok) after(() => sendOrderConfirmation(id).then(() => undefined));
  return response;
}
