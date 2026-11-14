import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Permanently deletes an archived product, with its sizes and image (super admin only).
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/archive/products/${encodeURIComponent(id)}`);
}
