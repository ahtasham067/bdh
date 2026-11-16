import { categorySlug } from '@/lib/categories';

// Brands (added after the port): a product may belong to one; categories stay shared, so a brand's
// page (/brands/<slug>) lists the categories that hold its products. The slug is stored with the brand
// (brands.slug), made from its name when the admin saves it.

export const BRANDS_PATH = '/brands';

/** "Dollar Pens" → "dollar-pens"; letters of any script are kept. */
export function brandSlug(name: string): string {
  return categorySlug(name) || 'brand';
}

/** A brand's page, e.g. "/brands/dollar". */
export function brandPath(slug: string): string {
  return `${BRANDS_PATH}/${encodeURIComponent(slug)}`;
}

/** A brand in the API's lists (GET /brands). */
export interface BrandSummary {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  /** Its products on sale (published, not archived). */
  productCount: number;
  /** Its logo (Cloudinary), when the admin uploaded one. */
  image?: string;
}

/** A category that holds a brand's products, on the brand's page (GET /brands/:slug). */
export interface BrandCategory {
  name: string;
  productCount: number;
}

export const BRAND_NAME_MAX = 80;
export const BRAND_DESCRIPTION_MAX = 1000;
