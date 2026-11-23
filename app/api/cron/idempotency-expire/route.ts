import type { NextRequest } from 'next/server';
import { cronRequestAuthorized } from '@/lib/server/cron-auth';
import { expireOrderRequests } from '@/lib/server/idempotency';

// Vercel Cron (vercel.json "crons"): deletes the Idempotency-Key claims older than a day, with the answers
// and sealed guest tokens they kept for retries (the mobile app's safe retries, M0b; lib/server/idempotency.ts).
// Only Vercel's call with the CRON_SECRET gets through (lib/server/cron-auth.ts).
export async function GET(request: NextRequest) {
  if (!cronRequestAuthorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  return Response.json({ deleted: await expireOrderRequests() });
}
