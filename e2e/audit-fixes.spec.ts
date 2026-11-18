import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, loginAdmin, resetData } from './support';
import { STORE_CONTACT, STORE_OUTLETS } from '../lib/store-contact';

// The site-wide audit: search, the dashboard's old tab links and totals, product visibility (drafts),
// admin pages behind the admin login, the login redirect, sharing, images, SEO and the CSV import.
test.beforeAll(resetData);

const EXPORT_HEADER =
  'Product ID,Product Name,Category,Description,Status,Featured,Track Stock,Colors,Image URL,Cost Per Piece,Size ID,Size Name,Size Code,SKU,Size Active,Default Size,Stock,Single Piece,Single Price,Single Discounted Price,Pack,Pieces Per Pack,Pack Price,Pack Discounted Price';

/** A row of the admin products table, by the product's name link (a draft's cell also says "Hidden"). */
function productRow(page: Page, name: string) {
  return page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
}

test('the header search goes to the matching products, with or without suggestions', async ({ page }) => {
  await page.goto('/');
  const search = page.getByPlaceholder('Search pens, paper, files').first();
  // Enter straight away, before any suggestion shows.
  await search.fill('Stapler');
  await search.press('Enter');
  await expect(page).toHaveURL('/products?search=Stapler');
  await expect(page.getByRole('heading', { name: 'Stapler', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Blue Ball Pen' })).toHaveCount(0);

  await page.getByPlaceholder('Search pens, paper, files').first().fill('zzzz');
  await page.getByPlaceholder('Search pens, paper, files').first().press('Enter');
  await expect(page).toHaveURL('/products?search=zzzz');
  await expect(page.locator('main')).toContainText('No products found matching your search');
});

test('old dashboard tab links open their pages, and the tiles count everything', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  const main = page.locator('main');
  await expect(main).toContainText(/Products\s*15/);
  await expect(main).toContainText(/Sales \(16 orders\)/);
  await page.goto('/admin/dashboard?tab=categories');
  await expect(page).toHaveURL('/admin/categories');
  await page.goto('/admin/dashboard?tab=orders');
  await expect(page).toHaveURL('/admin/orders');
});

test('admin pages need an admin login', async ({ page }) => {
  for (const path of ['/admin/products', '/admin/categories/new', '/admin/dashboard']) {
    await page.goto(path);
    await expect(page).toHaveURL('/admin/login');
  }
});

test('an admin session that has ended is noticed as soon as an admin page opens', async ({ page }) => {
  // Signed out elsewhere (or the database was reset): the stored token no longer works.
  await page.goto('/admin/login');
  await page.evaluate(() => localStorage.setItem('adminAuth', JSON.stringify({ id: 1, username: 'superadmin', role: 'admin', token: 'ended' })));
  await page.goto('/admin/products');
  await expect(page).toHaveURL('/admin/login');
  expect(await page.evaluate(() => localStorage.getItem('adminAuth'))).toBeNull();
});

test('logging in never sends the customer to another site', async ({ page }) => {
  await page.goto(`/login?redirect=${encodeURIComponent('https://example.com/steal')}`);
  await page.getByPlaceholder('your@email.com or 0300xxxxxxx').fill(ACCOUNTS.ali.email);
  await page.getByPlaceholder('••••••••').fill(ACCOUNTS.ali.password);
  await page.locator('form').getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/products');
});

test('Share copies the link where there is no share sheet', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    delete (Navigator.prototype as { share?: unknown }).share;
  });
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Share' }).click();
  await expect(page.locator('main').getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
});

test('a draft product is hidden from the shop until the admin publishes it', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/8');
  await page.locator('#status').selectOption('draft');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');

  await page.goto('/products');
  await expect(page.getByRole('heading', { name: 'Blue Ball Pen' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Stapler', exact: true })).toHaveCount(0);
  await page.goto('/products?search=Stapler');
  await expect(page.locator('main')).toContainText('No products found matching your search');
  await page.goto('/products/stapler');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();

  // Admins still see it, under Hidden (drafts), and can publish it again.
  await page.goto('/admin/products');
  await page.getByRole('button', { name: 'Hidden (drafts)' }).click();
  const row = productRow(page, 'Stapler');
  await expect(row).toBeVisible();
  await expect(productRow(page, 'Blue Ball Pen')).toHaveCount(0);
  await row.getByRole('button', { name: 'Publish' }).click();
  await expect(productRow(page, 'Stapler')).toHaveCount(0);

  await page.goto('/products/stapler');
  await expect(page.getByRole('heading', { level: 1, name: 'Stapler' })).toBeVisible();
});

test('products and categories without a photo request no image', async ({ page }) => {
  const missing: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin === new URL(page.url() || 'http://x').origin && /^\/(products|categories)\/[^/]+\.jpg$/.test(url.pathname)) missing.push(url.pathname);
  });
  await page.goto('/');
  await page.goto('/products');
  await page.goto('/products/stapler');
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/categories');
  await expect(page.getByRole('heading', { name: 'General Store' })).toBeVisible();
  expect(missing).toEqual([]);
});

test('share images, the sitemap and the footer point at pages that exist', async ({ page, request }) => {
  const imageOf = async (path: string) => /<meta property="og:image" content="([^"]+)"/.exec(await (await request.get(path)).text())?.[1];
  // A product photo is used as it is; a product without one gets the default image.
  const photo = await imageOf('/products/blue-ball-pen');
  expect(photo).toMatch(/^https:\/\/[^/]+\/\S+$/);
  expect(photo).not.toContain('onlinehttp');
  // Absolute, on the site's own address (NEXT_PUBLIC_SITE_URL; http://localhost:3000 on the test stack).
  expect(await imageOf('/products/stapler')).toMatch(/^https?:\/\/[^/]+\/og-default-image\.jpg$/);
  const image = await request.get('/og-default-image.jpg');
  expect(image.status()).toBe(200);
  expect(image.headers()['content-type']).toContain('image/jpeg');

  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const dead of ['/about', '/blog', '/terms-of-service', 'featured=true']) expect(sitemap).not.toContain(dead);
  // The FAQ page.
  expect(sitemap).toContain('/faq</loc>');
  expect(sitemap).toContain('/products/geometry-box');
  // Categories have pages of their own.
  expect(sitemap).toContain('/categories/stationery');
  expect(sitemap).not.toContain('?category=');

  await page.goto('/');
  await expect(page.locator('footer a[href="#"]')).toHaveCount(0);
  // The Google review page, in a new tab.
  const review = page.locator('footer').getByRole('link', { name: 'Rate us on Google' });
  await expect(review).toHaveAttribute('href', STORE_CONTACT.reviewUrl);
  await expect(review).toHaveAttribute('target', '_blank');
  // Our locations: each branch's pin on Google Maps, in a new tab.
  const locations = page.locator('footer').getByRole('list', { name: 'Our locations' });
  await expect(locations.getByRole('listitem')).toHaveCount(3);
  for (const outlet of STORE_OUTLETS) {
    await expect(locations.getByRole('listitem').filter({ hasText: outlet.area })).toHaveCount(1);
    const map = locations.getByRole('link', { name: `Open in Google Maps: ${outlet.area}` });
    await expect(map).toHaveAttribute('href', outlet.mapsUrl);
    await expect(map).toHaveAttribute('target', '_blank');
    await expect(map).toHaveAttribute('rel', 'noopener noreferrer');
  }
});

test('the CSV import keeps a quoted name with a comma in one field, and explains other files', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/import-export');
  const csv = [EXPORT_HEADER, '7,"Eraser, white",General Store,,published,No,No,,,10,,,,,,,42,Yes,20,,No,,,'].join('\n');
  await page.locator('#import-file').setInputFiles({ name: 'products.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Import file' }).click();
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'Import complete' })).toContainText('Import complete: 1 updated.');
  // The cost is for admins only.
  const login = await page.request.post('/api/admin/login', { data: { username: ACCOUNTS.admin.username, password: ACCOUNTS.admin.password } });
  const headers = { Authorization: `Bearer ${(await login.json()).token}` };
  const eraser = await (await page.request.get('/api/products/7', { headers })).json();
  expect(eraser).toMatchObject({ name: 'Eraser, white', stock: 42, sellingPrice: '20.0', purchasingPrice: '10.0', trackStockQuantity: false });

  await page
    .locator('#import-file')
    .setInputFiles({ name: 'products.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0]) });
  await page.getByRole('button', { name: 'Import file' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('This is an old Excel file (.xls).');

  await page
    .locator('#import-file')
    .setInputFiles({ name: 'products.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]) });
  await page.getByRole('button', { name: 'Import file' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText("This file couldn't be read.");
});
