import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The URL components/admin/product-size-management.tsx calls to set the default size (F-2).
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string; sizeId: string }> }) {
  const { id, sizeId } = await params;
  return passThrough(request, `/products/${encodeURIComponent(id)}/sizes/${encodeURIComponent(sizeId)}/set_default`);
}
