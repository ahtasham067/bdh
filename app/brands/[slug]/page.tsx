import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/seo/json-ld';
import { brandPath, BRANDS_PATH } from '@/lib/brands';
import { generateMetadata as seoMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema, collectionSchema } from '@/lib/seo-schema';
import { brandBySlug, firstProductPage, liveCategories, savedProductView } from '@/lib/server/storefront';
import { filtersFromSearchParams } from '@/lib/listing-filters';
import { parseSearchTerm } from '@/lib/listing-query';
import ProductsPageClient from '../../products/products-client';

// Rendered per request: prices and stock change with every order and admin edit (the backend runs
// in process, so Next can't tell from a fetch that this page is dynamic).
export const dynamic = 'force-dynamic';

type Params = Promise<{ slug: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const slugOf = async (params: Params) => {
  const { slug } = await params;
  try {
    return decodeURIComponent(slug).toLowerCase();
  } catch {
    return slug.toLowerCase();
  }
};

/** The brand's category the address asks for (`?category=`), when the brand has products in it. */
function chosenCategory(query: Record<string, string | string[] | undefined>, categories: { name: string }[]): string | undefined {
  const requested = typeof query.category === 'string' ? query.category : undefined;
  return requested && categories.some((entry) => entry.name === requested) ? requested : undefined;
}

// A brand's page: its products, filtered by the categories that hold them. A brand without products
// on sale, or narrowed by a category, a search, sort or price, is not indexed (its canonical is the
// brand's page).
export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: SearchParams }): Promise<Metadata> {
  const brand = await brandBySlug(await slugOf(params));
  if (!brand) return seoMetadata(pageSEO.notFound());
  const query = await searchParams;
  const narrowed = Boolean(chosenCategory(query, brand.categories)) || parseSearchTerm(query.search) !== '' || filtersFromSearchParams(query).filtered;
  return seoMetadata({ ...pageSEO.brand(brand, brandPath(brand.slug)), ...((brand.productCount === 0 || narrowed) && { noIndex: true }) });
}

export default async function BrandPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const brand = await brandBySlug(await slugOf(params));
  if (!brand) notFound();
  const query = await searchParams;
  const { sort, price } = filtersFromSearchParams(query);
  const search = parseSearchTerm(query.search);
  const [initial, categories, view] = await Promise.all([
    firstProductPage(chosenCategory(query, brand.categories), brand.slug, sort, price.min, price.max, search || undefined),
    liveCategories(),
    savedProductView(),
  ]);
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
        initialSearch={search}
      />
    </>
  );
}
