import type { Suite } from '../lib/types.ts';
import { del, get, post, put, scenario } from './builders.ts';
import { F13 } from './catalog-read.ts';
import { PRODUCT as P, SIZE as S } from './fixtures.ts';

const F1 = 'F-1: the sizes route no longer double-wraps product_size, so adding a size works.';
const F2 =
  'F-2: set default size works: Rails set_default always raises (it is missing from set_product_size) and the size editor calls a route that does not exist.';
const F5 = 'F-5: size create/update responses use the camelCase shape the size editor renders.';

// Body of components/admin/product-size-management.tsx#handleAddSize.
const componentSize = {
  product_size: { size_name: 'Small', size_code: 'S', price: 15, selling_price: 15, purchasing_price: 8, stock: 5, sku: 'ER-S', status: 'active', position: 1 },
};
const flatSize = (overrides: Record<string, unknown> = {}) => ({ ...componentSize.product_size, ...overrides });
const sizesOf = (productId: number) => `/api/products/${productId}/sizes`;

export const sizesWrite: Suite = {
  id: 'sizes-write',
  title: 'Product size management',
  scenarios: [
    scenario('create.flat', 'AD9', 'Add size with an unwrapped body', post(sizesOf(P.eraser), flatSize(), 'admin'), {
      db: ['products', 'product_sizes'],
      capture: { smallId: 'json:id' },
      candidate: { expectedDiff: F5 },
    }),
    scenario('create.second', 'AD9', 'Second size keeps the default', post(sizesOf(P.eraser), flatSize({ size_name: 'Large', size_code: 'L', sku: 'ER-L', position: 2 }), 'admin'), {
      db: ['products'],
      capture: { largeId: 'json:id' },
      candidate: { expectedDiff: F5 },
    }),
    scenario('create.duplicateSku', 'AD9', 'SKU is unique across products', post(sizesOf(P.eraser), flatSize({ sku: 'MS-S' }), 'admin')),
    scenario('create.invalidStatus', 'AD9', 'Unknown status', post(sizesOf(P.eraser), flatSize({ sku: 'ER-X', status: 'archived' }), 'admin')),
    scenario('create.empty', 'AD9', 'Empty body', post(sizesOf(P.eraser), {}, 'admin')),
    scenario('create.stockManager', ['AD9', 'AD3'], 'Any admin role may add sizes', post(sizesOf(P.eraser), flatSize({ size_name: 'Tiny', size_code: 'T', sku: 'ER-T', position: 3 }), 'stockManager'), {
      capture: { tinyId: 'json:id' },
      candidate: { expectedDiff: F5 },
    }),
    scenario('create.customer', 'AD9', 'Customer token', post(sizesOf(P.eraser), flatSize({ sku: 'ER-C' }), 'ali')),

    scenario('update.stock', 'AD9', 'Stock update', put(`${sizesOf(P.markerSet)}/${S.markerS}`, { product_size: { stock: 12 } }, 'admin'), {
      db: ['product_sizes'],
      candidate: { expectedDiff: F5 },
    }),
    scenario('update.sellingPrice', 'AD9', 'Selling price update', put(`${sizesOf(P.markerSet)}/${S.markerS}`, { product_size: { selling_price: 210 } }, 'admin'), {
      candidate: { expectedDiff: F5 },
    }),
    scenario(
      'update.bulkPrice',
      'AD9',
      'Bulk price update',
      put(`${sizesOf(P.markerSet)}/${S.markerM}`, { product_size: { price: 205, selling_price: 205, purchasing_price: 150 } }, 'admin'),
      { db: ['product_sizes'], candidate: { expectedDiff: F5 } },
    ),
    scenario('update.invalidStock', 'AD9', 'Negative stock', put(`${sizesOf(P.markerSet)}/${S.markerS}`, { product_size: { stock: -1 } }, 'admin')),
    scenario('update.discountIgnored', 'AD9', 'discounted_price is not permitted (D-6)', put(`${sizesOf(P.markerSet)}/${S.markerS}`, { product_size: { discounted_price: 150 } }, 'admin'), {
      db: ['product_sizes'],
      candidate: { expectedDiff: F5 },
    }),
    scenario('update.otherProduct', 'AD9', 'Size of another product', put(`${sizesOf(P.markerSet)}/${S.sketchA4}`, { product_size: { stock: 1 } }, 'admin')),

    scenario('delete.defaultBlocked', 'AD9', 'Default size cannot be deleted while others are active', del(`${sizesOf(P.markerSet)}/${S.markerS}`, 'admin')),
    scenario('delete.nonDefault', 'AD9', 'Delete a non-default size', del(`${sizesOf(P.markerSet)}/${S.markerM}`, 'admin'), {
      db: ['products', 'product_sizes'],
    }),
    scenario('delete.onlyActiveDefault', 'AD9', 'Deleting the last active size clears the default and order item links', del(`${sizesOf(P.markerSet)}/${S.markerS}`, 'admin'), {
      db: ['products', 'product_sizes', 'order_items'],
    }),
    scenario('delete.large', 'AD9', 'Delete a non-default size', del(`${sizesOf(P.eraser)}/{{largeId}}`, 'admin')),
    scenario('delete.tiny', 'AD9', 'Delete another non-default size', del(`${sizesOf(P.eraser)}/{{tinyId}}`, 'admin')),
    scenario('delete.lastActiveDefault', 'AD9', 'Deleting the only active size clears has_sizes', del(`${sizesOf(P.eraser)}/{{smallId}}`, 'admin'), {
      db: ['products', 'product_sizes'],
    }),
    scenario('delete.anon', 'AD9', 'Anonymous delete', del(`${sizesOf(P.sketchPad)}/${S.sketchA4}`)),

    scenario('reorder', 'AD9', 'Reorder sizes', put(sizesOf(P.sketchPad), { sizes: { [S.sketchA4]: 3, [S.sketchA5]: 1 } }, 'admin'), {
      db: ['product_sizes'],
    }),
    scenario('reorder.unknownSize', 'AD9', 'Reorder with a size of another product', put(sizesOf(P.sketchPad), { sizes: { [S.markerXL]: 2 } }, 'admin')),
    scenario('reorder.missing', 'AD9', 'Reorder without sizes', put(sizesOf(P.sketchPad), {}, 'admin')),

    scenario('list.after', 'AD9', 'Sizes after changes', get(sizesOf(P.markerSet), 'admin')),
    scenario('show.markerSet', ['AD9', 'C6'], 'Product after size changes', get(`/api/products/${P.markerSet}?include_sizes=true`), { candidate: { expectedDiff: F13 } }),
    scenario('show.eraser', ['AD9', 'C6'], 'Product whose sizes were all removed', get(`/api/products/${P.eraser}?include_sizes=true`), { candidate: { expectedDiff: F13 } }),
    scenario('show.sketchPad', ['AD9', 'C6'], 'Product after reorder', get(`/api/products/${P.sketchPad}?include_sizes=true`), { candidate: { expectedDiff: F13 } }),

    // Last: these change state once fixed (F-1, F-2), so running them earlier would alter what later scenarios see.
    scenario('setDefault.emptyBody', 'AD9', 'Empty PUT sets the default (Rails set_default always raises)', put(`${sizesOf(P.sketchPad)}/${S.sketchA4}`, undefined, 'admin'), {
      db: ['products'],
      candidate: { expectedDiff: F2 },
    }),
    scenario('setDefault.componentUrl', 'AD9', 'URL the size editor calls', put(`${sizesOf(P.sketchPad)}/${S.sketchA5}/set_default`, undefined, 'admin'), {
      candidate: { expectedDiff: F2 },
    }),
    scenario(
      'create.componentPayload',
      'AD9',
      'Add size as the UI sends it',
      post(sizesOf(P.priceMatchPen), { product_size: { ...componentSize.product_size, sku: 'PM-S' } }, 'admin'),
      { db: ['products', 'product_sizes'], candidate: { expectedDiff: F1 } },
    ),
  ],
};
