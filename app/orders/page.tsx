import type { Metadata } from 'next';
import { generateMetadata, pageSEO } from '@/lib/seo';
import OrdersPage from './client';

// Metadata on the server (kept out of search results); the page itself is ./client.tsx.
export const metadata: Metadata = generateMetadata(pageSEO.orders());

export default function Page() {
  return <OrdersPage />;
}
