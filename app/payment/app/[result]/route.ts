import { notFound } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { returnPage } from '@/lib/server/payments/app';
import { confirmAppReturn } from '@/lib/server/payments/http';

// Where PayFast sends the mobile app's customers back (docs/PAYMENTS.md, "The mobile app"):
// /payment/app/success and /payment/app/failed. What PayFast adds to the address is checked on the server,
// then the page opens the app at the order's payment. The address itself decides nothing.
const RESULTS = ['success', 'failed', 'cancelled'];

async function handle(request: NextRequest, { params }: { params: Promise<{ result: string }> }): Promise<Response> {
  if (!RESULTS.includes((await params).result)) notFound();
  return returnPage(await confirmAppReturn(request));
}

export const GET = handle;
export const POST = handle;
