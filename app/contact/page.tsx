import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { CONTACT_FAQ_IDS, faqEntries } from '@/lib/faq';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema, storeSchema } from '@/lib/seo-schema';
import ContactPage from './client';

// Metadata on the server (indexable); the page itself is ./client.tsx. The store's address, phone and
// hours as structured data, matching what the page shows. Its few FAQ answers need no settings; the
// FAQPage markup is on /faq only.
export const metadata: Metadata = generateMetadata(pageSEO.contact());

export default function Page() {
  const faq = faqEntries().filter((entry) => CONTACT_FAQ_IDS.includes(entry.id));
  return (
    <>
      <JsonLd
        schema={[
          storeSchema(),
          breadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Contact', path: '/contact' },
          ]),
        ]}
      />
      <ContactPage faq={faq} />
    </>
  );
}
