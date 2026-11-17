import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// One admin account: change it (name, email, role, sections, on or off) or delete it (the super admin
// only; enforced by the backend).
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/admin/staff/${encodeURIComponent(id)}`);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return passThrough(request, `/admin/staff/${encodeURIComponent(id)}`);
}
