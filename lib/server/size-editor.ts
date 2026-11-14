import 'server-only';
import { backendFetch } from '@/lib/server/backend';

/** A product size as the backend's size endpoints return it (the raw record). */
interface SizeRecord {
  id: number;
  size_name: string;
  size_code: string;
  price: string | null;
  selling_price: string | null;
  purchasing_price: string | null;
  discounted_price: string | null;
  stock: number;
  sku: string | null;
  status: string;
  position: number | null;
}

/**
 * F-5: components/admin/product-size-management.tsx renders sizes in the shape of
 * GET /products/:id?include_sizes=true, so a created or updated size is answered in that shape.
 * Inactive sizes are not listed there; they get the same fields from the record.
 */
export async function sizeForEditor(productId: string, record: SizeRecord) {
  const response = await backendFetch(`/products/${encodeURIComponent(productId)}?include_sizes=true`, {
    headers: { Accept: 'application/json' },
  });
  if (response.ok) {
    const product = await response.json();
    const listed = product.sizes?.find((size: { id: number }) => size.id === record.id);
    if (listed) return listed;
  }
  return {
    id: record.id,
    sizeName: record.size_name,
    sizeCode: record.size_code,
    price: record.discounted_price ?? record.selling_price,
    sellingPrice: record.selling_price,
    purchasingPrice: record.purchasing_price,
    stock: record.stock,
    sku: record.sku,
    status: record.status,
    position: record.position,
    inStock: record.stock > 0,
    isDefault: false,
  };
}
