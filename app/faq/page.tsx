import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { FAQ_PATH, faqEntries } from '@/lib/faq';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema, faqSchema } from '@/lib/seo-schema';
import { liveCategories, orderCutoffMinutes, storeSettings } from '@/lib/server/storefront';
import FaqPage from './client';

// Rendered per request: the answers quote the delivery rule, minimum order and order cutoff the admin
// sets, and the live categories (the backend runs in process, so Next can't tell this page is dynamic).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = generateMetadata(pageSEO.faq());

// The questions and answers in the HTML and as FAQPage structured data, word for word the same.
export default async function Page() {
  const [settings, leadMinutes, categories] = await Promise.all([storeSettings(), orderCutoffMinutes(), liveCategories()]);
  const names = categories?.map((category) => category.name);
  const entries = faqEntries({ settings, leadMinutes, categories: names });
  return (
    <>
      <JsonLd
        schema={[
          faqSchema(entries),
          breadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'FAQ', path: FAQ_PATH },
          ]),
        ]}
      />
      <FaqPage entries={entries} categories={names} />
    </>
  );
}
