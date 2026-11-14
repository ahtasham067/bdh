import type { FileSpec, FormValue, Suite } from '../lib/types.ts';
import { del, get, multipart, scenario } from './builders.ts';
import { CATEGORY_IMAGE_CHANGE, F16 } from './catalog-read.ts';
import { CATEGORY as C } from './fixtures.ts';

const F4 = 'F-4: deleting a category that has products returns 422 with code category_has_products instead of a 500.';

function categoryForm(name: string, description: string, image?: FileSpec): Array<[string, FormValue]> {
  const entries: Array<[string, FormValue]> = [
    ['category[name]', name],
    ['category[description]', description],
  ];
  if (image) entries.push(['category[image]', image]);
  return entries;
}

const jpg: FileSpec = { file: 'tiny.jpg', type: 'image/jpeg', name: 'office.jpg' };

export const categoriesWrite: Suite = {
  id: 'categories-write',
  title: 'Category create, update and delete',
  scenarios: [
    scenario('create.withImage', 'AD13', 'Create with image', multipart('POST', '/api/categories', categoryForm('Office Supplies', 'Files and folders', jpg), 'admin'), {
      db: ['categories'],
    }),
    scenario('create.noImage', 'AD13', 'Create without image', multipart('POST', '/api/categories', categoryForm('Toys', 'Small toys'), 'admin'), {
      candidate: { expectedDiff: CATEGORY_IMAGE_CHANGE },
    }),
    scenario('create.gifImage', 'AD13', 'GIF is allowed', multipart('POST', '/api/categories', categoryForm('Gifts', 'Wrapped', { file: 'tiny.gif', type: 'image/gif' }), 'admin')),
    scenario('create.webpImage', 'AD13', 'WebP is not allowed for categories', multipart('POST', '/api/categories', categoryForm('Webp Cat', 'x', { file: 'tiny.webp', type: 'image/webp' }), 'admin')),
    scenario('create.duplicate', 'AD13', 'Duplicate name', multipart('POST', '/api/categories', categoryForm('Stationery', 'again'), 'admin')),
    scenario('create.stockManager', ['AD13', 'AD3'], 'Stock managers cannot manage categories', multipart('POST', '/api/categories', categoryForm('Stock Cat', 'x'), 'stockManager')),
    scenario('create.anon', 'AD13', 'Anonymous create', multipart('POST', '/api/categories', categoryForm('Anon Cat', 'x'))),
    scenario('create.missingParams', 'AD13', 'No category fields', multipart('POST', '/api/categories', [['foo', 'bar']], 'admin')),

    scenario('update.rename', 'AD13', 'Rename keeps the image', multipart('PUT', `/api/categories/${C.art}`, categoryForm('Art & Craft', 'Colours, brushes and paper'), 'admin'), {
      db: ['categories'],
    }),
    scenario(
      'update.image',
      'AD13',
      'Replace the image',
      multipart('PUT', `/api/categories/${C.art}`, categoryForm('Art & Craft', 'Colours, brushes and paper', { file: 'tiny.png', type: 'image/png' }), 'admin'),
      { db: ['categories'] },
    ),
    scenario('update.byOriginalId', 'AD13', 'Update by original_id', multipart('PUT', '/api/categories/44', categoryForm('Legacy Renamed', 'Imported catalogue'), 'admin'), {
      candidate: { expectedDiff: CATEGORY_IMAGE_CHANGE },
    }),
    scenario('update.duplicate', 'AD13', 'Rename to an existing name', multipart('PUT', `/api/categories/${C.art}`, categoryForm('Stationery', 'x'), 'admin')),
    scenario('update.stockManager', ['AD13', 'AD3'], 'Stock manager update', multipart('PUT', `/api/categories/${C.art}`, categoryForm('Nope', 'x'), 'stockManager')),

    scenario('delete.withProducts', 'AD13', 'Category that still has products', del(`/api/categories/${C.stationery}`, 'admin'), {
      db: ['categories'],
      candidate: { expectedDiff: F4 },
    }),
    scenario('delete.stockManager', ['AD13', 'AD3'], 'Stock manager delete', del(`/api/categories/${C.art}`, 'stockManager')),
    scenario('delete.admin', 'AD13', 'Delete an empty category', del(`/api/categories/${C.art}`, 'admin'), { db: ['categories'], candidate: { expectedDiff: F16 } }),
    scenario('delete.notFound', 'AD13', 'Delete unknown category', del('/api/categories/999', 'admin')),
    scenario('index.after', 'AD13', 'Categories after changes', get('/api/categories'), { candidate: { expectedDiff: CATEGORY_IMAGE_CHANGE } }),
  ],
};
