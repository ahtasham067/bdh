import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// A product's pictures for the admin's product form (lib/server/backend/controllers/product-images.ts):
// the list, and one more picture per request (multipart `image`, passed through as it came).
type Context = { params: Promise<{ id: string }> };

// Cloudinary takes its time with a large photo.
export const maxDuration = 60;

const path = async ({ params }: Context) => `/products/${encodeURIComponent((await params).id)}/images`;

export async function GET(request: NextRequest, context: Context) {
  return passThrough(request, await path(context));
}

export async function POST(request: NextRequest, context: Context) {
  return passThrough(request, await path(context));
}
