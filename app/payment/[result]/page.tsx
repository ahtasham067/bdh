import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { generateMetadata, pageSEO } from '@/lib/seo';
import PaymentResultPage from './client';

// Where PayFast sends the customer back (docs/PAYMENTS.md): /payment/success, /payment/failed,
// /payment/cancelled. The address only picks the first words shown; what the page says in the end is
// the server's answer, confirmed with PayFast. Private: never indexed.
export const metadata: Metadata = generateMetadata(pageSEO.paymentResult());

const RESULTS = ['success', 'failed', 'cancelled'] as const;

export default async function Page({ params }: { params: Promise<{ result: string }> }) {
  const { result } = await params;
  if (!(RESULTS as readonly string[]).includes(result)) notFound();
  return <PaymentResultPage result={result as (typeof RESULTS)[number]} />;
}
