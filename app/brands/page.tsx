import type { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { generateMetadata as seoMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema } from '@/lib/seo-schema';
import { allBrands, liveCategories } from '@/lib/server/storefront';
import BrandsClient from './client';

// Rendered per request: the brands and their counts change with every admin edit.
export const dynamic = 'force-dynamic';

// Kept out of search results while no brand has products on sale (the page would be empty).
export async function generateMetadata(): Promise<Metadata> {
  const brands = await allBrands();
  const empty = brands !== null && !brands.some((brand) => brand.productCount > 0);
  return seoMetadata({ ...pageSEO.brands(), ...(empty && { noIndex: true }) });
}

export default async function BrandsPage() {
  const [brands, categories] = await Promise.all([allBrands(), liveCategories()]);
  return (
    <>
      <JsonLd
        schema={breadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Brands', path: '/brands' },
        ])}
      />
      <BrandsClient brands={brands} categories={categories?.map((category) => category.name)} />
    </>
  );
}
