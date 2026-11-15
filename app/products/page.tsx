import type { Metadata } from 'next';
import { permanentRedirect } from 'next/navigation';
import { categoryPath } from '@/lib/categories';
import { generateMetadata as seoMetadata, pageSEO } from '@/lib/seo';
import { firstProductPage, liveCategories, savedProductView } from '@/lib/server/storefront';
import { filtersFromSearchParams } from '@/lib/listing-filters';
import ProductsPageClient from './products-client';

// Rendered per request: prices and stock change with every order and admin edit (the backend runs
// in process, so Next can't tell from a fetch that this page is dynamic).
export const dynamic = 'force-dynamic';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const text = (value: string | string[] | undefined) => (typeof value === 'string' ? value.trim() : '');

// Search results are for visitors, not an indexable page of their own; nor is a sorted or priced list
// (its canonical is the product list).
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = await searchParams;
  const search = text(params.search);
  if (search) return seoMetadata(pageSEO.search(search));
  return seoMetadata({ ...pageSEO.products(), ...(filtersFromSearchParams(params).filtered && { noIndex: true }) });
}

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const search = text(params.search);
  const category = text(params.category);

  // Old category links (/products?category=Name) move to the category's own page, if it still exists.
  const categories = await liveCategories();
  let missingCategory: string | undefined;
  if (category && category !== 'All' && category !== 'all') {
    const found = categories?.find((entry) => entry.name === category);
    if (found) permanentRedirect(`${categoryPath(found.name)}${search ? `?search=${encodeURIComponent(search)}` : ''}`);
    if (categories) missingCategory = category;
  }

  // The categories and the first page arrive with the HTML (a search loads in the browser).
  const { sort, price } = filtersFromSearchParams(params);
  const [initial, view] = await Promise.all([search ? null : firstProductPage(undefined, undefined, sort, price.min, price.max), savedProductView()]);
  return <ProductsPageClient initial={initial} initialCategories={categories} initialView={view} missingCategory={missingCategory} />;
}
