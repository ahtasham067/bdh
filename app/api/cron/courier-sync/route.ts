import type { NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { cronBackendHeaders, cronRequestAuthorized } from '@/lib/server/cron-auth';

// Vercel Cron (vercel.json "crons"): refreshes the tracking of booked parcels not yet delivered
// (docs/COURIER.md). Only Vercel's call with the CRON_SECRET gets through (lib/server/cron-auth.ts).
export async function GET(request: NextRequest) {
  if (!cronRequestAuthorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const response = await backendFetch('/courier/sync', { method: 'POST', headers: cronBackendHeaders() });
  return Response.json(await response.json().catch(() => ({})), { status: response.status });
}
