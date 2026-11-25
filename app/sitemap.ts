import type { MetadataRoute } from 'next';
import { backendFetch } from '@/lib/server/backend';
import { brandPath, BRANDS_PATH } from '@/lib/brands';
import { CATEGORIES_PATH, categoryPath } from '@/lib/categories';
import { FAQ_PATH } from '@/lib/faq';
import { PRIVACY_POLICY_PATH } from '@/lib/privacy-policy';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { SHIPPING_POLICY_PATH } from '@/lib/shipping-policy';
import { TERMS_PATH } from '@/lib/terms';
import { productPath } from '@/lib/seo';
import { absoluteUrl } from '@/lib/site';

// sitemap.xml: the shop's indexable pages, built per request so the categories and products the
// admin adds, renames or deletes show up at once. Drafts and deleted products and categories are left
// out by the API; private pages (cart, checkout, account) are never listed. No lastModified: the API
// has no update time, and a made-up one misleads crawlers.
export const dynamic = 'force-dynamic';

const PER_PAGE = 1000;

async function read(path: string): Promise<unknown> {
  try {
    const response = await backendFetch(path, { headers: { Accept: 'application/json' } });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function categoryPages(): Promise<MetadataRoute.Sitemap> {
  const data = await read('/categories');
  const categories = Array.isArray(data) ? (data as { name: string }[]) : [];
  if (categories.length === 0) return [];
  return [
    { url: absoluteUrl(CATEGORIES_PATH), changeFrequency: 'weekly', priority: 0.8 },
    ...categories.map((category) => ({ url: absoluteUrl(categoryPath(category.name)), changeFrequency: 'weekly' as const, priority: 0.8 })),
  ];
}

async function brandPages(): Promise<MetadataRoute.Sitemap> {
  const data = await read('/brands');
  const brands = Array.isArray(data) ? (data as { slug: string; productCount?: number }[]) : [];
  // A brand without products on sale has an empty page: left out.
  const listed = brands.filter((brand) => (brand.productCount ?? 0) > 0);
  if (listed.length === 0) return [];
  return [
    { url: absoluteUrl(BRANDS_PATH), changeFrequency: 'weekly', priority: 0.7 },
    ...listed.map((brand) => ({ url: absoluteUrl(brandPath(brand.slug)), changeFrequency: 'weekly' as const, priority: 0.7 })),
  ];
}

async function productPages(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = [];
  for (let page = 1; page <= 50; page += 1) {
    const data = (await read(`/products?perPage=${PER_PAGE}&page=${page}`)) as { products?: { id: number; slug?: string | null }[] } | null;
    const products = Array.isArray(data?.products) ? data.products : [];
    for (const product of products) pages.push({ url: absoluteUrl(productPath(product)), changeFrequency: 'weekly', priority: 0.7 });
    if (products.length < PER_PAGE) break;
  }
  return pages;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [categories, brands, products] = await Promise.all([categoryPages(), brandPages(), productPages()]);
  return [
    { url: absoluteUrl('/'), changeFrequency: 'daily', priority: 1 },
    { url: absoluteUrl('/products'), changeFrequency: 'daily', priority: 0.9 },
    ...categories,
    ...brands,
    ...products,
    { url: absoluteUrl(FAQ_PATH), changeFrequency: 'monthly', priority: 0.6 },
    { url: absoluteUrl('/contact'), changeFrequency: 'monthly', priority: 0.5 },
    { url: absoluteUrl('/how-to-order'), changeFrequency: 'monthly', priority: 0.5 },
    { url: absoluteUrl(SHIPPING_POLICY_PATH), changeFrequency: 'monthly', priority: 0.5 },
    { url: absoluteUrl(RETURN_POLICY_PATH), changeFrequency: 'monthly', priority: 0.5 },
    { url: absoluteUrl(PRIVACY_POLICY_PATH), changeFrequency: 'yearly', priority: 0.3 },
    { url: absoluteUrl(TERMS_PATH), changeFrequency: 'yearly', priority: 0.3 },
  ];
}
