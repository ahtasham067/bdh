import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// An order as it was placed, for the admin's order page (admins only; enforced by the backend).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/details`);
}
