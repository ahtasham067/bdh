import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { PRIVACY_POLICY_PATH } from '@/lib/privacy-policy';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema } from '@/lib/seo-schema';
import PrivacyPolicyPage from './client';

// Metadata on the server (indexable); the page itself is ./client.tsx.
export const metadata: Metadata = generateMetadata(pageSEO.privacyPolicy());

export default function Page() {
  return (
    <>
      <JsonLd
        schema={breadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Privacy Policy', path: PRIVACY_POLICY_PATH },
        ])}
      />
      <PrivacyPolicyPage />
    </>
  );
}
