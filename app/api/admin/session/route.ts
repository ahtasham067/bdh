import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The signed-in admin, or 401 when the session has ended (AdminShell checks it on every admin page).
export async function GET(request: NextRequest) {
  return passThrough(request, '/admin/session');
}
