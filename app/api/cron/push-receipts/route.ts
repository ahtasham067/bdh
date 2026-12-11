import type { NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';
import { cronBackendHeaders, cronRequestAuthorized } from '@/lib/server/cron-auth';

// Vercel Cron (vercel.json "crons") and Supabase pg_cron (run_push_receipts, every 30 minutes): reads
// Expo's receipts for the pushes sent at least 15 minutes ago and removes the phones Expo no longer knows
// (docs/PUSH.md). Only the call with the CRON_SECRET gets through (lib/server/cron-auth.ts).
export async function GET(request: NextRequest) {
  if (!cronRequestAuthorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const response = await backendFetch('/push/receipts', { method: 'POST', headers: cronBackendHeaders() });
  return Response.json(await response.json().catch(() => ({})), { status: response.status });
}
