import type { Metadata } from 'next';
import { generateMetadata, pageSEO } from '@/lib/seo';
import OrderConfirmationPage from './client';

// Metadata on the server (kept out of search results); the page itself is ./client.tsx.
export const metadata: Metadata = generateMetadata(pageSEO.orderConfirmation());

export default function Page() {
  return <OrderConfirmationPage />;
}
