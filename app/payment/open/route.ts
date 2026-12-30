import type { NextRequest } from 'next/server';
import { paymentProvider } from '@/lib/server/payments';
import { expiredLinkPage, openForm, openingPage } from '@/lib/server/payments/app';

// The mobile app's way to PayFast's hosted page (docs/PAYMENTS.md, "The mobile app"): its in-app browser
// opens this address (`redirectUrl` of POST /api/payments/start), and the page posts the sealed form.
export async function GET(request: NextRequest) {
  const provider = paymentProvider();
  const form = provider && openForm(request.nextUrl.searchParams.get('s'), provider);
  return form ? openingPage(form) : expiredLinkPage();
}
