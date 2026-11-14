import type { Metadata } from 'next';
import { generateMetadata, pageSEO } from '@/lib/seo';
import WishlistPage from './client';

// Metadata on the server (kept out of search results); the page itself is ./client.tsx.
export const metadata: Metadata = generateMetadata(pageSEO.wishlist());

export default function Page() {
  return <WishlistPage />;
}
