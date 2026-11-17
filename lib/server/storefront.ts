import 'server-only';
import { cache } from 'react';
import type { InkProduct } from '@/components/ink/product-card';
import { cookies } from 'next/headers';
import type { FaqSettings } from '@/lib/faq';
import { parseProductView, PRODUCT_VIEW_COOKIE, type ProductView } from '@/lib/product-view';
import { storedStoreHours } from '@/lib/store-hours';
import type { BrandCategory, BrandSummary } from '@/lib/brands';
import { backendFetch } from '@/lib/server/backend';

// What the storefront's server pages load before the browser does: the live categories, the first
// page of products and a product's related products, so the HTML already lists them (for crawlers and a fast first paint). Cached per
// request, so metadata and the page share one load.

export interface ProductPage {
  products: InkProduct[];
  pagination: { currentPage: number; totalPages: number; totalCount: number };
}

export interface StoreCategory {
  id: number;
  name: string;
  description?: string | null;
  image?: string | null;
}

export const PRODUCTS_PER_PAGE = 20;

async function json<T>(path: string): Promise<T | null> {
  try {
    const response = await backendFetch(path, { headers: { Accept: 'application/json' } });
    return response.ok ? ((await response.json()) as T) : null;
  } catch (error) {
    console.error('[storefront] could not load', path, error);
    return null;
  }
}

/** The shop's (live) categories; null when they can't be loaded. */
export const liveCategories = cache(async (): Promise<StoreCategory[] | null> => {
  const data = await json<StoreCategory[]>('/categories');
  return Array.isArray(data) ? data : null;
});

/**
 * The first page of products (with their sizes), of one category or all, of one brand or all, in the
 * customer's sort and price range (lib/listing-filters.ts; absent: the newest first, any price); null
 * on failure.
 */
export const firstProductPage = cache(
  async (category?: string, brand?: string, sort?: string | null, minPrice?: number | null, maxPrice?: number | null): Promise<ProductPage | null> => {
    const query = new URLSearchParams({ page: '1', perPage: String(PRODUCTS_PER_PAGE), include_sizes: 'true' });
    if (category) query.set('category', category);
    if (brand) query.set('brand', brand);
    if (sort && sort !== 'newest') query.set('sort', sort);
    if (minPrice !== null && minPrice !== undefined) query.set('minPrice', String(minPrice));
    if (maxPrice !== null && maxPrice !== undefined) query.set('maxPrice', String(maxPrice));
    const data = await json<{ products?: InkProduct[]; pagination?: ProductPage['pagination'] }>(`/products?${query}`);
    if (!data || !Array.isArray(data.products)) return null;
    return {
      products: data.products,
      pagination: data.pagination ?? { currentPage: 1, totalPages: 1, totalCount: data.products.length },
    };
  },
);

/** The brands, by name, with their counts of products on sale; null when they can't be loaded. */
export const allBrands = cache(async (): Promise<BrandSummary[] | null> => {
  const data = await json<BrandSummary[]>('/brands');
  return Array.isArray(data) ? data : null;
});

/** The brands with products on sale in a category, with their count there; null on failure. */
export const brandsInCategory = cache(async (category: string): Promise<BrandSummary[] | null> => {
  const data = await json<BrandSummary[]>(`/brands?category=${encodeURIComponent(category)}`);
  return Array.isArray(data) ? data : null;
});

/** The brand chosen with `?brand=<slug>` on a product list, when it is one of `options` with products. */
export function chosenBrand(options: BrandSummary[] | null, slug: string | string[] | undefined): string {
  if (typeof slug !== 'string' || !slug.trim()) return '';
  const wanted = slug.trim().toLowerCase();
  return options?.find((brand) => brand.slug === wanted && brand.productCount > 0)?.slug ?? '';
}

/** A brand by its slug, with the categories that hold its products; null when there is none. */
export const brandBySlug = cache(async (slug: string): Promise<(BrandSummary & { categories: BrandCategory[] }) | null> => {
  const data = await json<BrandSummary & { categories?: BrandCategory[] }>(`/brands/${encodeURIComponent(slug)}`);
  return data && typeof data.name === 'string' ? { ...data, categories: Array.isArray(data.categories) ? data.categories : [] } : null;
});

/** Up to 12 products of the product's category, for its page; null on failure (the browser tries again). */
export const relatedProducts = cache(async (productId: number): Promise<InkProduct[] | null> => {
  const data = await json<{ success?: boolean; data?: InkProduct[] }>(`/products/${productId}/related`);
  return data?.success && Array.isArray(data.data) ? data.data : null;
});

/** The products the admin features on the home page (with their sizes), newest first; empty on failure. */
export const featuredProducts = cache(async (): Promise<InkProduct[]> => {
  const query = new URLSearchParams({ featured: 'true', page: '1', perPage: '10', include_sizes: 'true' });
  const data = await json<{ products?: InkProduct[] }>(`/products?${query}`);
  return Array.isArray(data?.products) ? data.products : [];
});

const numberOrNull = (value: unknown) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));

/** The delivery rule and minimum order the admin sets (GET /settings), for the FAQ and /llms.txt; null on failure. */
export const storeSettings = cache(async (): Promise<FaqSettings | null> => {
  const data = await json<Record<string, unknown>>('/settings');
  if (!data || !Number.isFinite(Number(data.deliveryCharge))) return null;
  return {
    deliveryPricing: data.deliveryPricing === 'distance' ? 'distance' : data.deliveryPricing === 'zones' ? 'zones' : 'flat',
    deliveryCharge: Number(data.deliveryCharge),
    freeDeliveryThreshold: Number(data.freeDeliveryThreshold) || 0,
    deliveryRatePerKm: numberOrNull(data.deliveryRatePerKm),
    deliveryMinCharge: numberOrNull(data.deliveryMinCharge),
    deliveryMaxKm: numberOrNull(data.deliveryMaxKm),
    minimumOrderAmount: Number(data.minimumOrderAmount) || 0,
    storeHours: storedStoreHours(data.storeHours),
    withinCityCharge: numberOrNull(data.withinCityCharge),
    outsideCityCharge: numberOrNull(data.outsideCityCharge),
    urgentEnabled: data.urgentEnabled === true,
    urgentCharge: numberOrNull(data.urgentCharge),
    onlinePayments: (data.onlinePayments as { enabled?: unknown } | undefined)?.enabled === true,
  };
});

/** Minutes before a delivery time starts when it stops taking orders (GET /ordering); null on failure. */
export const orderCutoffMinutes = cache(async (): Promise<number | null> => {
  const data = await json<{ leadMinutes?: unknown }>('/ordering');
  return numberOrNull(data?.leadMinutes);
});

/** Cards or list, as the customer last chose (the product_view cookie). */
export async function savedProductView(): Promise<ProductView> {
  return parseProductView((await cookies()).get(PRODUCT_VIEW_COOKIE)?.value);
}
