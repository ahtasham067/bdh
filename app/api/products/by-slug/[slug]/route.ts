import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return passThrough(request, `/products/by-slug/${encodeURIComponent(slug)}${request.nextUrl.search}`);
}
