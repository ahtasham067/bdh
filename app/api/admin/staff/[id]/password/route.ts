import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// A new password for an admin account, set by the super admin (enforced by the backend).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/admin/staff/${encodeURIComponent(id)}/password`);
}
