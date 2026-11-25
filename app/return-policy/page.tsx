import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema } from '@/lib/seo-schema';
import ReturnPolicyPage from './client';

// Metadata on the server (indexable); the page itself is ./client.tsx.
export const metadata: Metadata = generateMetadata(pageSEO.returnPolicy());

export default function Page() {
  return (
    <>
      <JsonLd
        schema={breadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Return & Refund Policy', path: RETURN_POLICY_PATH },
        ])}
      />
      <ReturnPolicyPage />
    </>
  );
}
