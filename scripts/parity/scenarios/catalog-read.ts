import type { Suite } from '../lib/types.ts';
import { get, rails, scenario } from './builders.ts';
import { CATEGORY as C, PRODUCT as P, SIZE as S } from './fixtures.ts';

export const CATEGORY_IMAGE_CHANGE =
  'Categories without an image: Rails serializes the Active Storage attachment object as `image`; the new backend returns ' +
  'the /categories/<name>.jpg fallback string Rails intended (plan Appendix B).';

// Approved changes made after the port (the scenarios that show them declare which).
export const F10 =
  'F-10: a discounted price of 0 (or not below the price) is no discount: the product sells at its price, and the admin ' +
  'API stores no discount and refuses a discount that is not below the price.';
export const F11 =
  'F-11: products import and export as an .xlsx workbook (one row per product or size, identified by ID, all or nothing), ' +
  'for signed-in admins only; the old CSV columns are no longer read.';
export const F13 = 'F-13: what a product costs the shop (purchasingPrice, of the product and its sizes) is sent to admins only; Rails sent it to everyone.';
export const F17 =
  'F-17: without an admin token, /api/products and /api/orders answer at most 100 per page (perPage is capped; the mobile ' +
  "app's contract, M0a); admin pages send their token and keep their sizes.";
export const F14 = 'F-14: passwords need at least 8 characters (Rails: 6), so the "too short" messages say 8.';
export const F15 = "F-15: images may be up to 4 MB (Rails: 5 MB), under Vercel's 4.5 MB request limit, so the message says 4MB.";
export const F16 = 'F-16: deleting a category or product archives it (deleted_at) for the super admin to restore; the row stays, out of every list.';
/** Routes removed for security (S1 in docs/SECURITY_AUDIT.md): unused, they served costs to anyone. */
export const REMOVED_ROUTE = 'Removed: the unused legacy /api/admin/products routes served product costs without a login (S1).';

const F12 =
  'F-12: the listing passes include_sizes through, and search suggestions take hasDiscount from the API (it compared ' +
  'decimal strings) and carry the size and pack prices the suggestions show.';

const slug = (value: string) => rails(get(`/api/products/by-slug/${value}?include_sizes=true`));

export const catalogRead: Suite = {
  id: 'catalog-read',
  title: 'Storefront and admin catalogue reads, and Rails-only read endpoints',
  scenarios: [
    // C1 listing, as called by the home page, /products, the dashboard and the manual-order page.
    scenario('products.index.default', 'C1', 'Listing with default pagination', get('/api/products'), { candidate: { expectedDiff: F13 } }),
    scenario('products.index.page2', 'C1', 'Second page of four', get('/api/products?page=2&perPage=4'), { candidate: { expectedDiff: F13 } }),
    scenario('products.index.lastPage', 'C1', 'Partial last page', get('/api/products?page=4&perPage=4'), { candidate: { expectedDiff: F13 } }),
    scenario('products.index.pastEnd', 'C1', 'Page past the end', get('/api/products?page=99&perPage=4')),
    scenario('products.index.perPageZero', 'C1', 'perPage=0 falls back to 10', get('/api/products?perPage=0'), { candidate: { expectedDiff: F13 } }),
    scenario('products.index.pageNotNumber', 'C1', 'Non-numeric page falls back to 1', get('/api/products?page=abc&perPage=3'), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.index.perPage1000', ['C1', 'AD16'], 'Manual-order page loads 1000', get('/api/products?perPage=1000'), {
      candidate: { expectedDiff: `${F10} ${F17}` },
    }),
    scenario('products.index.home', 'C1', 'Home page first page', get('/api/products?page=1&perPage=20'), { candidate: { expectedDiff: F10 } }),
    scenario('products.index.category', 'C1', 'Category filter by exact name', get('/api/products?page=1&perPage=20&category=Stationery'), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.index.categoryUnknown', 'C1', 'Unknown category name applies no filter', get('/api/products?perPage=50&category=Nope'), {
      candidate: { expectedDiff: F10 },
    }),
    scenario('products.index.categoryAll', 'C1', 'category=all', get('/api/products?perPage=3&category=all'), { candidate: { expectedDiff: F13 } }),
    scenario('products.index.categoryWrongCase', 'C1', 'Category names are case-sensitive', get('/api/products?perPage=50&category=stationery'), {
      candidate: { expectedDiff: F10 },
    }),
    scenario('products.index.categoryId', ['C1', 'AD4'], 'categoryId filter', get(`/api/products?perPage=50&categoryId=${C.general}`), {
      candidate: { expectedDiff: F10 },
    }),
    scenario('products.index.categoryIdShadowing', 'C1', 'categoryId filters by the real FK', get(`/api/products?perPage=50&categoryId=${C.shadowing}`), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.index.categoryIdEmpty', 'C1', 'Empty categoryId is not forwarded', get('/api/products?perPage=3&categoryId='), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.index.search', 'C1', 'Name search', get('/api/products?perPage=50&search=pen'), { candidate: { expectedDiff: F13 } }),
    scenario('products.index.searchUpper', 'C1', 'Name search is case-insensitive', get('/api/products?perPage=50&search=PEN'), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.index.searchPercent', 'C1', '% is a wildcard in search', get('/api/products?perPage=50&search=%25'), {
      candidate: { expectedDiff: F10 },
    }),
    scenario('products.index.searchUnderscore', 'C1', '_ is a wildcard in search', get('/api/products?perPage=50&search=_'), {
      candidate: { expectedDiff: F10 },
    }),
    scenario('products.index.searchUrdu', 'C1', 'Urdu search', get('/api/products?search=%D9%82%D9%84%D9%85'), { candidate: { expectedDiff: F13 } }),
    scenario('products.index.searchNoMatch', 'C1', 'Search without results', get('/api/products?search=zzz')),
    scenario('products.index.stockLow', ['C1', 'AD4'], 'Low-stock filter (stock <= 10)', get('/api/products?perPage=50&stockFilter=low'), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.index.stockUnknown', 'C1', 'Unknown stockFilter is ignored', get('/api/products?perPage=3&stockFilter=high'), {
      candidate: { expectedDiff: F13 },
    }),
    scenario(
      'products.index.dashboardFilters',
      'AD4',
      'Dashboard search + low stock + category',
      get(`/api/products?page=1&perPage=10&search=pen&stockFilter=low&categoryId=${C.stationery}`),
      { candidate: { expectedDiff: F13 } },
    ),
    scenario(
      'products.index.statusDropped',
      ['AD4', 'AD8'],
      'Draft/Published filter is dropped by the route',
      get('/api/products?page=1&perPage=10&status=draft'),
      { candidate: { expectedDiff: F13 } },
    ),
    scenario(
      'products.index.includeSizesDropped',
      'C1',
      'include_sizes is not forwarded by the list route',
      get('/api/products?perPage=3&include_sizes=true'),
      { candidate: { expectedDiff: F12 } },
    ),
    scenario('products.index.railsWithSizes', 'AD11', 'Rails listing with sizes (export call)', rails(get('/api/products?perPage=10000&include_sizes=true')), {
      candidate: { skip: 'The export route makes this call internally; export.* scenarios cover it end to end.' },
    }),
    scenario(
      'products.index.railsWithSizesCategory',
      'AD11',
      'Rails listing with sizes for one category (export call)',
      rails(get('/api/products?perPage=10000&include_sizes=true&category=Stationery')),
      { candidate: { skip: 'The export route makes this call internally; export.* scenarios cover it end to end.' } },
    ),

    // C4 / C6 / C9 single product.
    scenario('products.show.plain', ['C4', 'C9'], 'Product with image', get(`/api/products/${P.bluePen}`), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.withSizes', ['C6', 'C9'], 'Sized product with sizes', get(`/api/products/${P.markerSet}?include_sizes=true`), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.show.inactiveDefaultSize', ['C6', 'C9'], 'Default size is inactive', get(`/api/products/${P.sketchPad}?include_sizes=true`), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.show.sizesNotRequested', 'C9', 'Sized product without include_sizes', get(`/api/products/${P.markerSet}`), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.show.discount', 'C9', 'Discount 90 of 120, legacy image column', get(`/api/products/${P.redNotebook}`), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.show.discount2', 'C9', 'Discount 100 of 150', get(`/api/products/${P.geometryBox}`), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.discountZero', 'C9', 'discounted_price 0 counts as a discount (D-1)', get(`/api/products/${P.glueStick}`), {
      candidate: { expectedDiff: F10 },
    }),
    scenario('products.show.discountEqualsPrice', 'C9', 'Discount equal to price is no discount', get(`/api/products/${P.priceMatchPen}`), {
      candidate: { expectedDiff: F13 },
    }),
    scenario('products.show.untrackedStock', 'C9', 'Untracked stock is in stock', get(`/api/products/${P.eraser}`), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.outOfStock', 'C9', 'Tracked stock 0', get(`/api/products/${P.stapler}`), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.urduName', 'C4', 'Non-Latin name has an empty slug', get(`/api/products/${P.urduPen}`), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.accentedName', 'C4', 'Accented name slug', get(`/api/products/${P.cafePencil}`), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.byOriginalId', 'C4', 'Lookup by legacy original_id', get('/api/products/1001'), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.shadowedById', 'C4', 'original_id wins over id', get(`/api/products/${P.shadowedProduct}`), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.leadingDigits', 'C4', 'Ruby to_i: "3abc" finds product 3', get('/api/products/3abc'), { candidate: { expectedDiff: F13 } }),
    scenario('products.show.notFound', 'C4', 'Unknown id', get('/api/products/999')),
    scenario('products.show.notNumeric', 'C4', 'Non-numeric id', get('/api/products/abc')),
    scenario(
      'products.show.extraParams',
      'C4',
      'Unknown query params are forwarded and ignored',
      get(`/api/products/${P.bluePen}?include_sizes=false&foo=bar`),
      { candidate: { expectedDiff: F13 } },
    ),

    // C4 server-rendered product page: Rails called directly by app/products/[id]/page.tsx.
    scenario('products.bySlug.slug', 'C4', 'By slug', slug('blue-ball-pen'), { candidate: { expectedDiff: F13 } }),
    scenario('products.bySlug.nameWithDashes', 'C4', 'Name with dashes, different case', slug('Blue-Ball-Pen'), { candidate: { expectedDiff: F13 } }),
    scenario('products.bySlug.nameWithSpaces', 'C4', 'Lower-cased name', slug('red%20notebook'), { candidate: { expectedDiff: F13 } }),
    scenario('products.bySlug.accented', 'C4', 'Transliterated slug', slug('cafe-creme-pencil'), { candidate: { expectedDiff: F13 } }),
    scenario('products.bySlug.urdu', 'C4', 'Urdu name (empty slug)', slug('%D9%82%D9%84%D9%85'), { candidate: { expectedDiff: F13 } }),
    scenario('products.bySlug.numericOriginalId', 'C4', 'Numeric slug falls back to original_id', slug('1001'), { candidate: { expectedDiff: F13 } }),
    scenario('products.bySlug.numericShadow', 'C4', 'Numeric slug matching an original_id', slug('12'), { candidate: { expectedDiff: F13 } }),
    scenario('products.bySlug.numericPlainId', 'C4', 'Numeric slug that is only an id', slug('1')),
    scenario('products.bySlug.missing', 'C4', 'Unknown slug', slug('no-such-product')),
    scenario('products.bySlug.showFallback', 'C4', 'Page fallback lookup by id', rails(get(`/api/products/${P.bluePen}?include_sizes=true`)), {
      candidate: { expectedDiff: F13 },
    }),

    // C5 related products: the browser calls Rails directly today; Rails applies no ORDER BY.
    scenario('products.related', 'C5', 'Related products', rails(get(`/api/products/${P.bluePen}/related`)), {
      unordered: ['$.body.data'],
      candidate: { expectedDiff: F13, path: `/api/products/${P.bluePen}/related` },
    }),
    scenario('products.related.byOriginalId', 'C5', 'Related by original_id', rails(get('/api/products/1001/related')), {
      unordered: ['$.body.data'],
      candidate: { path: '/api/products/1001/related' },
    }),
    scenario('products.related.otherCategory', 'C5', 'Related in General Store', rails(get(`/api/products/${P.sketchPad}/related`)), {
      unordered: ['$.body.data'],
      candidate: { expectedDiff: F10, path: `/api/products/${P.sketchPad}/related` },
    }),
    scenario('products.related.notFound', 'C5', 'Related for unknown product', rails(get('/api/products/999/related')), {
      candidate: { path: '/api/products/999/related' },
    }),

    // C2 / C3 categories.
    scenario('categories.index', 'C2', 'All categories', get('/api/categories'), { candidate: { expectedDiff: CATEGORY_IMAGE_CHANGE } }),
    scenario('categories.index.search', 'C2', 'Category search', get('/api/categories?search=sta')),
    scenario('categories.index.searchNone', 'C2', 'Category search without results', get('/api/categories?search=zzz')),
    scenario('categories.index.searchPercent', 'C2', '% is a wildcard', get('/api/categories?search=%25'), {
      candidate: { expectedDiff: CATEGORY_IMAGE_CHANGE },
    }),
    scenario('categories.show.withImage', 'C3', 'Category with image', get(`/api/categories/${C.stationery}`)),
    scenario('categories.show.noImage', 'C3', 'Category without image', get(`/api/categories/${C.general}`), {
      candidate: { expectedDiff: CATEGORY_IMAGE_CHANGE },
    }),
    scenario('categories.show.byOriginalId', 'C3', 'Lookup by original_id', get('/api/categories/44'), {
      candidate: { expectedDiff: CATEGORY_IMAGE_CHANGE },
    }),
    scenario('categories.show.shadowed', 'C3', 'original_id wins over id', get(`/api/categories/${C.shadowed}`), {
      candidate: { expectedDiff: CATEGORY_IMAGE_CHANGE },
    }),
    scenario('categories.show.notFound', 'C3', 'Unknown category', get('/api/categories/999')),
    scenario('categories.show.notNumeric', 'C3', 'Non-numeric category id', get('/api/categories/abc')),

    // C7 search autocomplete.
    scenario('search.basic', 'C7', 'Suggestions', get('/api/products/search?q=pen&limit=8'), { candidate: { expectedDiff: F12 } }),
    scenario('search.limit', 'C7', 'Suggestions limit', get('/api/products/search?q=pen&limit=2'), { candidate: { expectedDiff: F12 } }),
    scenario('search.defaultLimit', 'C7', 'Default limit', get('/api/products/search?q=pen'), { candidate: { expectedDiff: F12 } }),
    scenario('search.discounts', 'C7', 'hasDiscount from string comparison (D-2)', get('/api/products/search?q=o&limit=20'), {
      candidate: { expectedDiff: F12 },
    }),
    scenario('search.empty', 'C7', 'Empty query', get('/api/products/search?q=')),
    scenario('search.missing', 'C7', 'Missing query', get('/api/products/search')),
    scenario('search.noMatch', 'C7', 'No suggestions', get('/api/products/search?q=zzz')),
    scenario('search.upper', 'C7', 'Case-insensitive suggestions', get('/api/products/search?q=NOTE'), { candidate: { expectedDiff: F12 } }),

    // AD10 / AD11 admin product pages.
    scenario('adminProducts.list', 'AD10', 'Admin product list defaults', get('/api/admin/products'), { candidate: { skip: REMOVED_ROUTE } }),
    scenario('adminProducts.list.paged', 'AD10', 'Admin product list page 2', get('/api/admin/products?page=2&perPage=5'), {
      candidate: { skip: REMOVED_ROUTE },
    }),
    scenario('adminProducts.list.filtered', 'AD10', 'Products page filters', get('/api/admin/products?category=Stationery&search=pen&perPage=1000'), {
      candidate: { skip: REMOVED_ROUTE },
    }),
    scenario('adminProducts.list.categoryAll', 'AD10', 'category=all', get('/api/admin/products?category=all&perPage=1000'), {
      candidate: { skip: REMOVED_ROUTE },
    }),
    scenario('adminProducts.show', 'AD10', 'Admin product with sizes', get(`/api/admin/products/${P.markerSet}`), { candidate: { skip: REMOVED_ROUTE } }),
    scenario('adminProducts.show.notFound', 'AD10', 'Admin product unknown', get('/api/admin/products/999'), { candidate: { skip: REMOVED_ROUTE } }),
    scenario('adminProducts.show.byOriginalId', 'AD10', 'Admin product by original_id', get('/api/admin/products/1001'), {
      candidate: { skip: REMOVED_ROUTE },
    }),
    scenario('export.all', 'AD11', 'CSV export of everything', get('/api/admin/products/export?perPage=10000'), { candidate: { expectedDiff: F11 } }),
    scenario('export.category', 'AD11', 'CSV export of one category', get('/api/admin/products/export?category=Stationery&perPage=10000'), {
      candidate: { expectedDiff: F11 },
    }),
    scenario('export.unknownCategory', 'AD11', 'CSV export with unknown category', get('/api/admin/products/export?category=Nope'), {
      candidate: { expectedDiff: F11 },
    }),

    // AD9 size reads (admin only).
    scenario('sizes.list.anon', 'AD9', 'Sizes need an admin token', get(`/api/products/${P.markerSet}/sizes`)),
    scenario('sizes.list.admin', 'AD9', 'Active sizes as raw rows', get(`/api/products/${P.markerSet}/sizes`, 'admin')),
    scenario('sizes.list.stockManager', ['AD9', 'AD3'], 'Stock manager may read sizes', get(`/api/products/${P.markerSet}/sizes`, 'stockManager')),
    scenario('sizes.list.customer', ['AD9', 'AD3'], 'Customer token is rejected', get(`/api/products/${P.markerSet}/sizes`, 'ali')),
    scenario('sizes.list.notFound', 'AD9', 'Sizes of unknown product', get('/api/products/999/sizes', 'admin')),
    scenario('sizes.show', 'AD9', 'Single size (Rails only)', rails(get(`/api/products/${P.markerSet}/sizes/${S.markerS}`, 'admin'))),
    scenario('sizes.show.otherProduct', 'AD9', 'Size of another product', rails(get(`/api/products/${P.markerSet}/sizes/${S.sketchA4}`, 'admin'))),
    scenario('sizes.list.byOriginalId', 'AD9', 'Sizes by product original_id', rails(get('/api/products/1001/sizes', 'admin'))),

    // AD17 monthly revenue: Rails only, no UI.
    scenario('revenues.admin', 'AD17', 'Monthly revenue', rails(get('/api/revenues', 'admin')), { unordered: ['$.body'] }),
    scenario('revenues.range', 'AD17', 'Revenue in February', rails(get('/api/revenues?startDate=2026-02-01&endDate=2026-02-28', 'admin')), {
      unordered: ['$.body'],
    }),
    scenario('revenues.startOnly', 'AD17', 'Revenue from March', rails(get('/api/revenues?startDate=2026-03-01', 'admin')), {
      unordered: ['$.body'],
    }),
    scenario('revenues.stockManager', ['AD17', 'AD3'], 'Stock manager is forbidden', rails(get('/api/revenues', 'stockManager'))),
    scenario('revenues.customer', 'AD17', 'Customer is unauthorized', rails(get('/api/revenues', 'ali'))),
    scenario('revenues.anon', 'AD17', 'Anonymous is unauthorized', rails(get('/api/revenues'))),
    scenario('revenues.badDate', 'AD17', 'Unparseable date', rails(get('/api/revenues?startDate=notadate', 'admin'))),

    // P2 health and P5 the broken v1 search.
    scenario('health.up', 'P2', 'Rails health check', rails(get('/up')), { candidate: { path: '/api/health', expectedDiff: 'Replaced by /api/health.' } }),
    scenario('health.root', 'P2', 'Rails root status', rails(get('/')), { candidate: { path: '/api/health', expectedDiff: 'Replaced by /api/health.' } }),
    scenario('v1search.basic', 'P5', 'v1 search always fails', rails(get('/api/v1/products/search?q=pen')), {
      candidate: { skip: 'Not ported: always returns 500 and has no callers (P5).' },
    }),
    scenario('v1search.empty', 'P5', 'v1 search empty query', rails(get('/api/v1/products/search?q=')), {
      candidate: { skip: 'Not ported: always returns 500 and has no callers (P5).' },
    }),
  ],
};
