import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema } from '@/lib/seo-schema';
import { TERMS_PATH } from '@/lib/terms';
import TermsPage from './client';

// Metadata on the server (indexable); the page itself is ./client.tsx.
export const metadata: Metadata = generateMetadata(pageSEO.terms());

export default function Page() {
  return (
    <>
      <JsonLd
        schema={breadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Terms & Conditions', path: TERMS_PATH },
        ])}
      />
      <TermsPage />
    </>
  );
}
