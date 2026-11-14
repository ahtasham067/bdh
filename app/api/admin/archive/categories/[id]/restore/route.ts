import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// Restores an archived category (super admin only).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/categories/${encodeURIComponent(id)}/restore`);
}
