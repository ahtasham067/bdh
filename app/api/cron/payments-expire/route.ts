import type { NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { cronBackendHeaders, cronRequestAuthorized } from '@/lib/server/cron-auth';

// Vercel Cron (vercel.json "crons"): releases online orders left unpaid past their deadline, so their
// stock goes back on sale (docs/PAYMENTS.md). Vercel sends "Authorization: Bearer <CRON_SECRET>";
// anything else is refused (lib/server/cron-auth.ts). Orders are also released whenever someone opens
// them or checks out.

export async function GET(request: NextRequest) {
  if (!cronRequestAuthorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const response = await backendFetch('/payments/expire', { method: 'POST', headers: cronBackendHeaders() });
  return Response.json(await response.json().catch(() => ({})), { status: response.status });
}
