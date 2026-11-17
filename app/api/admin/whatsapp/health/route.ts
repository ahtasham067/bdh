import { NextRequest } from 'next/server';
import { passThrough } from '@/lib/server/backend';

// The WhatsApp set-up check on the admin's Settings: missing settings (names only), the number as
// Meta sees it, and the template (admins who change settings; enforced by the backend).
export async function GET(request: NextRequest) {
  return passThrough(request, '/whatsapp/health');
}
