import { timingSafeEqual } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { backendFetch } from '@/lib/server/backend';

// Vercel Cron (vercel.json "crons"): releases online orders left unpaid past their deadline, so their
// stock goes back on sale (docs/PAYMENTS.md). Vercel sends "Authorization: Bearer <CRON_SECRET>";
// anything else is refused. Orders are also released whenever someone opens them or checks out.

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 16) return false;
  const a = Buffer.from(`Bearer ${secret}`);
  const b = Buffer.from(request.headers.get('authorization') ?? '');
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const response = await backendFetch('/payments/expire', { method: 'POST', headers: { 'x-cron-secret': process.env.CRON_SECRET!.trim() } });
  return Response.json(await response.json().catch(() => ({})), { status: response.status });
}
