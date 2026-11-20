import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Makes one of a product's pictures its cover (the one cards, the cart and orders show).
type Context = { params: Promise<{ id: string; imageId: string }> };

export async function PUT(request: NextRequest, { params }: Context) {
  const { id, imageId } = await params;
  return passThrough(request, `/products/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}/cover`);
}
