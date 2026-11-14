import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema } from '@/lib/seo-schema';
import HowToOrderPage from './client';

// Metadata on the server (indexable); the page itself is ./client.tsx.
export const metadata: Metadata = generateMetadata(pageSEO.howToOrder());

export default function Page() {
  return (
    <>
      <JsonLd
        schema={breadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'How to Place an Order', path: '/how-to-order' },
        ])}
      />
      <HowToOrderPage />
    </>
  );
}
