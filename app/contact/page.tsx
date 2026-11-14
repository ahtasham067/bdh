import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { CONTACT_FAQ_IDS, faqEntries } from '@/lib/faq';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema, storeSchema } from '@/lib/seo-schema';
import { storeSettings } from '@/lib/server/storefront';
import ContactPage from './client';

// Metadata on the server (indexable); the page itself is ./client.tsx. The store's outlets, phone and
// opening hours as structured data, matching what the page shows. The FAQPage markup is on /faq only.
export const metadata: Metadata = generateMetadata(pageSEO.contact());

// Rendered per request: the opening hours are the admin's (the backend runs in process, so Next can't
// tell from a fetch that this page is dynamic).
export const dynamic = 'force-dynamic';

export default async function Page() {
  const settings = await storeSettings();
  const faq = faqEntries({ settings }).filter((entry) => CONTACT_FAQ_IDS.includes(entry.id));
  return (
    <>
      <JsonLd
        schema={[
          storeSchema(settings?.storeHours),
          breadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Contact', path: '/contact' },
          ]),
        ]}
      />
      <ContactPage faq={faq} storeHours={settings?.storeHours} />
    </>
  );
}
