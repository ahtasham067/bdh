import type { Suite } from '../lib/types.ts';
import { get, multipart, scenario } from './builders.ts';
import { F11 } from './catalog-read.ts';

// Header row written by /api/admin/products/export.
const EXPORT_HEADER =
  'Product ID,Product Name,Category,Size,Size ID,Price,Selling Price,Purchasing Price,Stock,SKU,Size Status,Featured,Track Stock Quantity,Status,Created At';

const updateCsv = [
  EXPORT_HEADER,
  '1,"Blue Ball Pen","Stationery","N/A",,50,55,30,77,"","",Yes,Yes,"published","2026-01-02T09:00:00.000Z"',
  '5,"Marker Set","Stationery","Small",1,200,205,150,11,"MS-S","active",No,Yes,"published","2026-01-02T13:00:00.000Z"',
  '5,"Marker Set","Stationery","Medium",2,250,250,180,4,"MS-M","inactive",No,Yes,"published","2026-01-02T13:00:00.000Z"',
  '999,"Ghost","Stationery","N/A",,1,1,1,1,"","",No,No,"published","2026-01-02T13:00:00.000Z"',
].join('\n');

// Older product-only files (no size columns).
const legacyCsv = ['ID,Name,Price,Stock,Featured', '3,Geometry Box,150,33,No'].join('\n');

const csv = (text: string) => ({ text, name: 'products.csv', type: 'text/csv' });
const importAs = (file: ReturnType<typeof csv> | { fromVar: string; name: string; type: string }, as?: 'admin' | 'stockManager') =>
  multipart('POST', '/api/admin/products/import', [['file', file]], as);

export const importSuite: Suite = {
  id: 'import',
  title: 'Product CSV import',
  scenarios: [
    scenario('noFile', 'AD12', 'No file', multipart('POST', '/api/admin/products/import', [['other', 'x']], 'admin'), { candidate: { expectedDiff: F11 } }),
    scenario('wrongType', 'AD12', 'Unsupported file type', multipart('POST', '/api/admin/products/import', [['file', { text: 'hello', name: 'notes.txt' }]], 'admin'), { candidate: { expectedDiff: F11 } }),
    scenario('headerOnly', 'AD12', 'Header without rows', importAs(csv(EXPORT_HEADER), 'admin'), { candidate: { expectedDiff: F11 } }),
    scenario('noToken', 'AD12', 'Import without a token: every update fails', importAs(csv(updateCsv)), { db: ['products', 'product_sizes'], candidate: { expectedDiff: F11 } }),
    scenario('admin', 'AD12', 'Product and size updates', importAs(csv(updateCsv), 'admin'), { db: ['products', 'product_sizes'], candidate: { expectedDiff: F11 } }),
    scenario('legacyColumns', ['AD12', 'AD3'], 'Product-only file as stock manager', importAs(csv(legacyCsv), 'stockManager'), { db: ['products'], candidate: { expectedDiff: F11 } }),
    scenario('export', 'AD11', 'Export for a round trip', get('/api/admin/products/export?perPage=10000'), { capture: { exported: 'text' }, candidate: { expectedDiff: F11 } }),
    scenario('roundTrip', 'AD12', 'Import the exported file', importAs({ fromVar: 'exported', name: 'products.csv', type: 'text/csv' }, 'admin'), {
      db: ['products', 'product_sizes'],
      candidate: { expectedDiff: F11 },
    }),
  ],
};
