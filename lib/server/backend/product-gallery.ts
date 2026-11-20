import 'server-only';
import { coverFirst, type ProductImage } from '@/lib/product-images';
import { check, db } from './data';

// A product's pictures from public.product_images (migration 20261119000001), cover first, then in
// upload order. The admin's image routes list them all; the product details add them when there are
// several (one picture is the product's `image` already).

interface ImageRow {
  id: number;
  url: string;
  position: number;
  is_cover: boolean;
}

export async function productImages(productId: number): Promise<ProductImage[]> {
  const rows = check(await db().from('product_images').select('id, url, position, is_cover').eq('product_id', productId)) as ImageRow[];
  return coverFirst(rows.map((row) => ({ id: row.id, url: row.url, isCover: row.is_cover, position: row.position })));
}

/** `images` for a product's details: only when it has two or more (the cover is its `image`). */
export async function galleryField(productId: number): Promise<{ images?: { id: number; url: string; isCover: boolean }[] }> {
  const images = await productImages(productId);
  return images.length > 1 ? { images: images.map(({ id, url, isCover }) => ({ id, url, isCover })) } : {};
}
