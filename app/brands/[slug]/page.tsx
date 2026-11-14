import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/seo/json-ld';
import { brandPath, BRANDS_PATH } from '@/lib/brands';
import { generateMetadata as seoMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema, collectionSchema } from '@/lib/seo-schema';
import { brandBySlug, firstProductPage, liveCategories, savedProductView } from '@/lib/server/storefront';
import ProductsPageClient from '../../products/products-client';

// Rendered per request: prices and stock change with every order and admin edit (the backend runs
// in process, so Next can't tell from a fetch that this page is dynamic).
export const dynamic = 'force-dynamic';

type Params = Promise<{ slug: string }>;

const slugOf = async (params: Params) => {
  const { slug } = await params;
  try {
    return decodeURIComponent(slug).toLowerCase();
  } catch {
    return slug.toLowerCase();
  }
};

// A brand's page: its products, filtered by the categories that hold them.
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const brand = await brandBySlug(await slugOf(params));
  if (!brand) return seoMetadata(pageSEO.notFound());
  return seoMetadata({ ...pageSEO.brand(brand, brandPath(brand.slug)), ...(brand.productCount === 0 && { noIndex: true }) });
}

export default async function BrandPage({ params }: { params: Params }) {
  const brand = await brandBySlug(await slugOf(params));
  if (!brand) notFound();
  const [initial, categories, view] = await Promise.all([firstProductPage(undefined, brand.slug), liveCategories(), savedProductView()]);
  return (
    <>
      <JsonLd
        schema={[
          breadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Brands', path: BRANDS_PATH },
            { name: brand.name, path: brandPath(brand.slug) },
          ]),
          collectionSchema({ name: `${brand.name} products`, path: brandPath(brand.slug), items: initial?.products ?? [] }),
        ]}
      />
      <ProductsPageClient
        brand={{ name: brand.name, slug: brand.slug, description: brand.description, categories: brand.categories }}
        initial={initial}
        initialCategories={categories}
        initialView={view}
      />
    </>
  );
}
