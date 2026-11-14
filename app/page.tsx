import type { Metadata, Viewport } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { storeSchema, websiteSchema } from '@/lib/seo-schema';
import { featuredProducts, firstProductPage, liveCategories, savedProductView } from '@/lib/server/storefront';
import HomeClient from './page-client';

// Rendered per request: prices and stock change with every order and admin edit (the backend runs
// in process, so Next can't tell from a fetch that this page is dynamic).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = generateMetadata(pageSEO.home());

// The browser bar in the blue of the pastel skin's top bar (--color-pastel-blue, app/theme-pastel.css),
// deeper at night; the other pages keep the layout's deep emerald.
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#2F4A9E' },
    { media: '(prefers-color-scheme: dark)', color: '#0D1231' },
  ],
};

// The store (address, hours, phone) and the site's product search for search engines; the categories,
// the featured products and the first page of products come with the HTML.
export default async function Home() {
  const [initial, featured, categories, view] = await Promise.all([firstProductPage(), featuredProducts(), liveCategories(), savedProductView()]);
  return (
    <>
      <JsonLd schema={[storeSchema(), websiteSchema()]} />
      <HomeClient initial={initial} featured={featured} initialCategories={categories} initialView={view} />
    </>
  );
}
