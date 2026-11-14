import type { FileSpec, FormValue, Suite } from '../lib/types.ts';
import { del, get, multipart, put, scenario } from './builders.ts';
import { F10, F13, F15 } from './catalog-read.ts';
import { CATEGORY as C, PRODUCT as P } from './fixtures.ts';

const F3 = 'F-3: /api/admin/products/[id] now authenticates with the caller token, so admin delete/update work.';
// The toggle makes Geometry Box a draft: its responses carry status "draft", and later snapshots of
// the products table show it.
const F7 = 'F-7: the dashboard publish toggle saves status, so Geometry Box becomes a draft.';

function productForm(fields: Record<string, string>, image?: FileSpec): Array<[string, FormValue]> {
  const entries: Array<[string, FormValue]> = Object.entries(fields).map(([key, value]) => [`product[${key}]`, value]);
  if (image) entries.push(['product[image_file]', image]);
  return entries;
}

// Field order of app/admin/products/new/page.tsx.
const createFields = (overrides: Record<string, string> = {}) => ({
  name: 'New Gel Pen',
  price: '80',
  selling_price: '80',
  purchasing_price: '50',
  category_id: String(C.stationery),
  description: 'Gel pen with rubber grip',
  stock: '25',
  track_stock_quantity: 'true',
  ...overrides,
});

// app/admin/products/[id]/page.tsx sends back the API's strings; an empty discount becomes "0".
const editRecycledPen = {
  name: 'Pen 100% Recycled',
  price: '55.0',
  selling_price: '55.0',
  purchasing_price: '35.0',
  discounted_price: '0',
  category_id: String(C.stationery),
  description: 'Pen 100% Recycled description',
  stock: '40',
  track_stock_quantity: 'true',
  status: 'published',
};

const jpg: FileSpec = { file: 'tiny.jpg', type: 'image/jpeg', name: 'gel-pen.jpg' };

export const productsWrite: Suite = {
  id: 'products-write',
  title: 'Product create, update and delete',
  scenarios: [
    scenario('create.admin', 'AD5', 'Create with image', multipart('POST', '/api/products', productForm(createFields(), jpg), 'admin'), {
      db: ['products'],
    }),
    scenario('create.stockManager', ['AD5', 'AD3'], 'Stock manager creates', multipart('POST', '/api/products', productForm(createFields({ name: 'Stock Pen' })), 'stockManager')),
    scenario('create.anon', 'AD5', 'Anonymous create', multipart('POST', '/api/products', productForm(createFields({ name: 'Anon Pen' })))),
    scenario('create.customer', ['AD5', 'AD3'], 'Customer create', multipart('POST', '/api/products', productForm(createFields({ name: 'Customer Pen' })), 'ali')),
    scenario('create.invalidPrice', 'AD5', 'Selling price 0', multipart('POST', '/api/products', productForm(createFields({ name: 'Free Pen', selling_price: '0' })), 'admin')),
    scenario('create.missingParams', 'AD5', 'No product fields', multipart('POST', '/api/products', [['foo', 'bar']], 'admin')),
    scenario(
      'create.duplicateName',
      'AD5',
      'Duplicate name: the slug is set after validation, so a duplicate slug is saved (D-13)',
      multipart('POST', '/api/products', productForm(createFields({ name: 'Blue Ball Pen' })), 'admin'),
      { db: ['products'] },
    ),
    scenario('create.urduName', 'AD5', 'Non-Latin name gets an empty slug', multipart('POST', '/api/products', productForm(createFields({ name: 'کاپی' })), 'admin'), {
      db: ['products'],
    }),
    scenario('create.urduNameAgain', 'AD5', 'Empty slugs do not collide', multipart('POST', '/api/products', productForm(createFields({ name: 'ربڑ' })), 'admin')),
    scenario('create.accentedName', 'AD5', 'Transliterated slug', multipart('POST', '/api/products', productForm(createFields({ name: 'Crème Brûlée Marker' })), 'admin')),
    scenario(
      'create.json',
      'AD5',
      'JSON body (the route wraps it in product)',
      { method: 'POST', path: '/api/products', as: 'admin', json: { name: 'Json Pen', selling_price: 30, purchasing_price: 10, category_id: C.general, stock: 3 } },
    ),
    scenario(
      'create.textFile',
      'AD5',
      'Non-image upload is rejected',
      multipart('POST', '/api/products', productForm(createFields({ name: 'Text Pen' }), { file: 'notes.txt', type: 'text/plain' }), 'admin'),
    ),
    scenario(
      'create.imageTooLarge',
      'AD5',
      'Image over 5MB is rejected',
      multipart('POST', '/api/products', productForm(createFields({ name: 'Huge Pen' }), { file: 'too-large.jpg', type: 'image/jpeg' }), 'admin'),
      { candidate: { expectedDiff: F15 } },
    ),
    scenario(
      'create.webpImage',
      'AD5',
      'WebP is allowed for products',
      multipart('POST', '/api/products', productForm(createFields({ name: 'Webp Pen' }), { file: 'tiny.webp', type: 'image/webp' }), 'admin'),
    ),
    scenario('create.unknownCategory', 'AD5', 'Unknown category', multipart('POST', '/api/products', productForm(createFields({ name: 'Lost Pen', category_id: '999' })), 'admin')),
    scenario(
      'create.booleanStrings',
      'AD5',
      'Rails boolean casting',
      multipart('POST', '/api/products', productForm(createFields({ name: 'Flag Pen', track_stock_quantity: 'false', featured: '0' })), 'admin'),
      { db: ['products'] },
    ),
    scenario('create.nonNumericPrice', 'AD5', 'Non-numeric price', multipart('POST', '/api/products', productForm(createFields({ name: 'Nan Pen', selling_price: 'abc' })), 'admin')),

    scenario('update.editFormNoDiscount', 'AD6', 'Edit form without discount stores 0 (D-1)', multipart('PUT', `/api/products/${P.recycledPen}`, productForm(editRecycledPen), 'admin'), {
      db: ['products'],
      candidate: { expectedDiff: F10 },
    }),
    scenario('update.duplicateSlugBlocked', 'AD6', 'A product sharing its slug can no longer be edited (D-13)', put(`/api/products/${P.bluePen}`, { stock: 99 }, 'admin')),
    scenario(
      'update.editFormWithImage',
      'AD6',
      'Edit form with a new image',
      multipart(
        'PUT',
        `/api/products/${P.redNotebook}`,
        productForm({ ...editRecycledPen, name: 'Red Notebook', price: '90.0', selling_price: '120.0', purchasing_price: '70.0', discounted_price: '90.0', description: 'Red Notebook description', stock: '5' }, {
          file: 'tiny.png',
          type: 'image/png',
          name: 'notebook.png',
        }),
        'admin',
      ),
      { db: ['products'], candidate: { expectedDiff: F10 } },
    ),
    scenario('update.statusToggle', ['AD6', 'AD8'], 'Dashboard publish toggle has no effect', put(`/api/products/${P.geometryBox}`, { status: 'draft' }, 'admin'), {
      db: ['products'],
      candidate: { expectedDiff: F7 },
    }),
    scenario('update.stockManager', ['AD6', 'AD3'], 'Stock manager updates', put(`/api/products/${P.geometryBox}`, { stock: 7 }, 'stockManager'), {
      candidate: { expectedDiff: F7 },
    }),
    scenario('update.anon', 'AD6', 'Anonymous update', put(`/api/products/${P.geometryBox}`, { stock: 1 })),
    scenario('update.notFound', 'AD6', 'Unknown product', put('/api/products/999', { stock: 1 }, 'admin')),
    scenario('update.invalid', 'AD6', 'Invalid price', put(`/api/products/${P.geometryBox}`, { selling_price: 0 }, 'admin'), { candidate: { expectedDiff: F10 } }),
    scenario('update.renameKeepsSlug', 'AD6', 'Slug is not regenerated on rename', put(`/api/products/${P.cafePencil}`, { name: 'Café Pencil Deluxe' }, 'admin'), {
      db: ['products'],
      candidate: { expectedDiff: F7 },
    }),
    scenario('update.byOriginalId', 'AD6', 'Update by original_id', put('/api/products/1001', { stock: 1 }, 'admin')),
    scenario(
      'update.clearDiscount',
      'AD6',
      'Blank discount clears it',
      multipart('PUT', `/api/products/${P.redNotebook}`, productForm({ discounted_price: '' }), 'admin'),
      { db: ['products'], candidate: { expectedDiff: F7 } },
    ),
    scenario('show.afterEdit', 'AD6', 'Price after the edit form (D-1)', get(`/api/products/${P.recycledPen}`), { candidate: { expectedDiff: F10 } }),
    scenario('show.afterClear', 'AD6', 'Product after clearing the discount', get(`/api/products/${P.redNotebook}`), { candidate: { expectedDiff: F13 } }),

    scenario('delete.stockManager', ['AD7', 'AD3'], 'Stock managers cannot delete', del(`/api/products/${P.stapler}`, 'stockManager')),
    scenario('delete.anon', 'AD7', 'Anonymous delete', del(`/api/products/${P.stapler}`)),
    scenario('delete.admin', 'AD7', 'Delete', del(`/api/products/${P.stapler}`, 'admin'), { db: ['products'], candidate: { expectedDiff: F7 } }),
    scenario('delete.sized', 'AD7', 'Delete a sized product', del(`/api/products/${P.markerSet}`, 'admin'), {
      db: ['products', 'product_sizes', 'order_items'],
      candidate: { expectedDiff: F7 },
    }),
    scenario('delete.notFound', 'AD7', 'Delete unknown product', del('/api/products/999', 'admin')),
    scenario('show.deleted', 'AD7', 'Deleted product is gone', get(`/api/products/${P.stapler}`)),

    scenario('adminDelete.noToken', ['AD10', 'AD7'], '/admin/products delete as the page sends it today', del(`/api/admin/products/${P.eraser}`), {
      candidate: { expectedDiff: F3 },
    }),
    scenario('adminDelete.withToken', ['AD10', 'AD7'], '/admin/products delete with the admin token (F-3)', del(`/api/admin/products/${P.eraser}`, 'admin'), {
      db: ['products'],
      candidate: { expectedDiff: F3 },
    }),
    scenario('adminUpdate.withToken', 'AD10', 'Unused admin update route', put(`/api/admin/products/${P.geometryBox}`, { product: { stock: 9 } }, 'admin'), {
      candidate: { expectedDiff: F3 },
    }),
  ],
};
