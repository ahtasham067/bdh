import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Deletes one of a product's pictures (the next one becomes the cover when it was the cover).
type Context = { params: Promise<{ id: string; imageId: string }> };

export async function DELETE(request: NextRequest, { params }: Context) {
  const { id, imageId } = await params;
  return passThrough(request, `/products/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}`);
}
