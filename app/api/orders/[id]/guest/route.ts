import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// A guest's own order, for its confirmation page: the token of the order link comes in the body, so it
// never appears in a URL or a log. The backend answers 404 for any other order or token.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/orders/${encodeURIComponent(id)}/guest`);
}
