import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { generateMetadata, pageSEO } from '@/lib/seo';
import { storeSchema, websiteSchema } from '@/lib/seo-schema';
import { allBrands, featuredProducts, firstProductPage, liveCategories, savedProductView, storeSettings } from '@/lib/server/storefront';
import HomeClient from './page-client';

// Rendered per request: prices and stock change with every order and admin edit (the backend runs
// in process, so Next can't tell from a fetch that this page is dynamic).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = generateMetadata(pageSEO.home());

// The store (address, hours, phone) and the site's product search for search engines; the categories,
// the brands, the featured products and the first page of products come with the HTML.
export default async function Home() {
  const [initial, featured, categories, view, settings, brands] = await Promise.all([
    firstProductPage(),
    featuredProducts(),
    liveCategories(),
    savedProductView(),
    storeSettings(),
    allBrands(),
  ]);
  return (
    <>
      <JsonLd schema={[storeSchema(settings?.storeHours), websiteSchema()]} />
      <HomeClient
        initial={initial}
        featured={featured}
        initialCategories={categories}
        initialView={view}
        storeHours={settings?.storeHours}
        brands={brands}
      />
    </>
  );
}
