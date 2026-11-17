import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The Team page: every admin account, and a new one (the super admin only; enforced by the backend).
export async function GET(request: NextRequest) {
  return passThrough(request, '/admin/staff');
}

export async function POST(request: NextRequest) {
  return passThrough(request, '/admin/staff');
}
