import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Related products for the product page (same category, up to 12).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/products/${encodeURIComponent(id)}/related${request.nextUrl.search}`);
}
