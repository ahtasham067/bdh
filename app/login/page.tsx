import type { Metadata } from 'next';
import { generateMetadata, pageSEO } from '@/lib/seo';
import LoginPage from './client';

// Metadata on the server (kept out of search results); the page itself is ./client.tsx.
export const metadata: Metadata = generateMetadata(pageSEO.login());

export default function Page() {
  return <LoginPage />;
}
