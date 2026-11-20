import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { categoryPath } from '@/lib/categories';
import { generateMetadata as generateSEOMetadata, pageSEO, productPath } from '@/lib/seo';
import { breadcrumbSchema, productSchema } from '@/lib/seo-schema';
import { ProductPageClient } from './client';
import { backendFetch } from '@/lib/server/backend';
import { liveCategories, relatedProducts, storeSettings } from '@/lib/server/storefront';
import type { ProductJson } from '@/lib/client/purchase';

// Rendered per request: prices and stock change with every order and admin edit (the backend runs
// in process, so Next can't tell from a fetch that this page is dynamic).
export const dynamic = 'force-dynamic';

/** The product API's JSON, as the page uses it (sizes with their single piece / pack prices). */
export interface ProductPageData extends ProductJson {
  category?: string | null;
  /** Only on products that have one: linked to its page, and named in the structured data. */
  brand?: { id: number; name: string; slug: string } | null;
  description?: string | null;
  priceRange?: string | null;
  /** Its pictures, cover first, only when it has several (added after the port); `image` is the cover. */
  images?: { id: number; url: string; isCover: boolean }[] | null;
}

// Loaded once per request: metadata and the page share it.
const getProduct = cache(async (idOrSlug: string): Promise<ProductPageData | null> => {
  try {
    // First try to find by slug
    let response = await backendFetch(`/products/by-slug/${idOrSlug}?include_sizes=true`, {
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });

    if (response.ok) {
      const data = await response.json();
      return transformProductData(data);
    }

    // If slug lookup fails, try treating as ID (backward compatibility)
    response = await backendFetch(`/products/${idOrSlug}?include_sizes=true`, {
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    });

    if (response.status === 404) return null;
    // Anything else is a failure rather than a missing product: app/error.tsx shows it.
    if (!response.ok) throw new Error(`Loading product ${idOrSlug} failed with status ${response.status}`);

    const data = await response.json();
    return transformProductData(data);
  } catch (error) {
    console.error('Error fetching product:', error);
    throw error;
  }
});

function transformProductData(data: ProductPageData): ProductPageData {
  // Colors and pack selling are present only on products that use them.
  return { ...data, description: data.description || '', colors: data.colors ?? [] };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const product = await getProduct(id);

  if (!product) {
    return generateSEOMetadata({
      title: 'Product Not Found',
      description: 'The product you are looking for could not be found.',
      noIndex: true,
    });
  }

  return generateSEOMetadata(pageSEO.product(product));
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await getProduct(id);

  if (!product) {
    notFound();
  }

  // One address per product: /products/5 moves to /products/marker-set.
  if (product.slug && decodeURIComponent(id) !== product.slug) permanentRedirect(productPath(product));

  // The categories (header row, footer) and the related products come with the HTML, as links.
  const [related, categories, settings] = await Promise.all([relatedProducts(product.id), liveCategories(), storeSettings()]);
  const offer = productSchema(product);
  const crumbs = [
    { name: 'Home', path: '/' },
    ...(product.category ? [{ name: product.category, path: categoryPath(product.category) }] : [{ name: 'Products', path: '/products' }]),
    { name: product.name, path: productPath(product) },
  ];
  return (
    <>
      <JsonLd schema={offer ? [offer, breadcrumbSchema(crumbs)] : breadcrumbSchema(crumbs)} />
      <ProductPageClient
        key={product.id}
        product={product}
        initialRelated={related}
        categories={categories?.map((category) => category.name)}
        storeHours={settings?.storeHours}
      />
    </>
  );
}
