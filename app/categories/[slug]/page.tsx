import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JsonLd } from '@/components/seo/json-ld';
import { categoryPath, findBySlug } from '@/lib/categories';
import { generateMetadata as seoMetadata, pageSEO } from '@/lib/seo';
import { breadcrumbSchema } from '@/lib/seo-schema';
import { allBrands, brandsInCategory, firstProductPage, liveCategories, savedProductView } from '@/lib/server/storefront';
import { filtersFromSearchParams } from '@/lib/listing-filters';
import { chosenBrand, parseSearchTerm } from '@/lib/listing-query';
import ProductsPageClient from '../../products/products-client';

// Rendered per request: prices and stock change with every order and admin edit (the backend runs
// in process, so Next can't tell from a fetch that this page is dynamic).
export const dynamic = 'force-dynamic';

type Params = Promise<{ slug: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function loadCategories() {
  const categories = await liveCategories();
  if (!categories) throw new Error('The categories could not be loaded');
  return categories;
}

async function categoryFor(slug: string) {
  return findBySlug(await loadCategories(), slug) ?? null;
}

// A category's page: its name, description and photo make the title, description and share card.
// Searching in it (the header's category search, `?search=`) is for visitors: not indexed, and the
// canonical stays the category's page.
export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: SearchParams }): Promise<Metadata> {
  const category = await categoryFor((await params).slug);
  if (!category) return seoMetadata(pageSEO.notFound());
  const query = await searchParams;
  // Searching in it, sorting or pricing it, or narrowing it to a brand: the canonical stays the category's page.
  const narrowed = [query.search, query.brand].some((value) => typeof value === 'string' && value.trim() !== '') || filtersFromSearchParams(query).filtered;
  return seoMetadata({ ...pageSEO.category(category, categoryPath(category.name)), ...(narrowed && { noIndex: true }) });
}

export default async function CategoryPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const categories = await loadCategories();
  const category = findBySlug(categories, (await params).slug) ?? null;
  // Unknown, renamed or deleted categories: 404.
  if (!category) notFound();
  const query = await searchParams;
  // The brands with products in it, as filter chips; `?brand=` narrows the list to one: any brand with
  // products on sale, so a brand with none here lists nothing (and says so) instead of being ignored.
  const [brands, everyBrand] = await Promise.all([brandsInCategory(category.name), allBrands()]);
  const brand = chosenBrand(everyBrand, query.brand);
  const search = parseSearchTerm(query.search);
  const { sort, price } = filtersFromSearchParams(query);
  const [initial, view] = await Promise.all([
    firstProductPage(category.name, brand?.slug, sort, price.min, price.max, search || undefined),
    savedProductView(),
  ]);
  return (
    <>
      <JsonLd
        schema={breadcrumbSchema([
          { name: 'Home', path: '/' },
          { name: 'Products', path: '/products' },
          { name: category.name, path: categoryPath(category.name) },
        ])}
      />
      <ProductsPageClient
        category={{ name: category.name, description: category.description }}
        initial={initial}
        initialCategories={categories}
        initialView={view}
        brandOptions={brands}
        brandFilter={brand?.slug ?? ''}
        brandFilterName={brand?.name}
        initialSearch={search}
      />
    </>
  );
}
