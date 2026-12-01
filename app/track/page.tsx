import type { Metadata } from 'next';
import { Suspense } from 'react';
import { generateMetadata, pageSEO } from '@/lib/seo';
import TrackPage from './client';

// Metadata on the server; the page itself is ./client.tsx (it reads ?cn= from the WhatsApp button's link).
export const metadata: Metadata = generateMetadata(pageSEO.track());

export default function Page() {
  return (
    <Suspense>
      <TrackPage />
    </Suspense>
  );
}
