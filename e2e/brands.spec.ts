import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, adminToken, contrastProblems, fitsWidth, loginAdmin, resetData } from './support';

// Brands: the admin adds them (Catalog → Brands) and gives products one (the product form's Brand);
// customers open /brands and a brand's page, where its products are filtered by the categories that
// hold them; a search naming a brand finds its products and points to its page. A brand still on a
// product can't be deleted; stock managers can't manage brands.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

async function updateProduct(request: APIRequestContext, id: number, multipart: Record<string, string>) {
  const response = await request.put(`/api/products/${id}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` }, multipart });
  expect(response.ok(), await response.text()).toBe(true);
}

let dollar = 0;

test('the admin adds a brand; the same name in other capitals is refused', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/brands');
  await expect(page.getByText('No brands yet. Add the first one above.')).toBeVisible();
  await page.getByLabel('Brand name').fill('Dollar');
  await page.getByLabel('Description').fill('Pens and markers made in Pakistan.');
  await page.getByRole('button', { name: 'Add brand' }).click();
  await expect(page.getByText('Dollar added.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Brands' })).toContainText('0 products on sale');

  await page.getByLabel('Brand name').fill('DOLLAR');
  await page.getByRole('button', { name: 'Add brand' }).click();
  await expect(page.getByText('Name has already been taken')).toBeVisible();

  await page.getByLabel('Brand name').fill('Piano');
  await page.getByLabel('Description').fill('');
  await page.getByRole('button', { name: 'Add brand' }).click();
  await expect(page.getByText('Piano added.')).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);

  const brands = (await (await page.request.get('/api/brands')).json()) as { id: number; name: string; slug: string }[];
  dollar = brands.find((brand) => brand.name === 'Dollar')!.id;
  expect(brands.map((brand) => brand.slug)).toEqual(['dollar', 'piano']);
});

test('the product form gives a product its brand', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/1');
  await page.locator('#brand').click();
  await page.getByRole('combobox', { name: 'Search brands' }).fill('doll');
  await page.getByRole('option', { name: 'Dollar', exact: true }).click();
  await expect(page.locator('#brand')).toHaveText('Dollar');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/admin\/products(\?|$)/);
  const product = await (await page.request.get('/api/products/1')).json();
  expect(product.brand).toEqual({ id: dollar, name: 'Dollar', slug: 'dollar' });
});

test('customers browse brands, a brand by category, and find it by search', async ({ page, request }) => {
  // A second Dollar product, in another category.
  await updateProduct(request, 7, { 'product[brand_id]': String(dollar) });

  await page.goto('/brands');
  const tiles = page.getByRole('region', { name: 'Brands' });
  await expect(tiles.getByRole('link')).toHaveCount(1); // Piano has no products yet: not listed.
  await expect(tiles).toContainText('Dollar');
  await expect(tiles).toContainText('2 products');
  await tiles.getByRole('link', { name: /Dollar/ }).click();

  await expect(page).toHaveURL('/brands/dollar');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dollar');
  await expect(page.locator('main')).toContainText('Pens and markers made in Pakistan.');
  const pills = page.getByRole('group', { name: 'Dollar by category' });
  await expect(pills.getByRole('button')).toHaveCount(3);
  await expect(pills.getByRole('button', { name: /^All categories/ })).toHaveAttribute('aria-pressed', 'true');
  const grid = page.locator('main [data-view]');
  await expect(grid.locator('article')).toHaveCount(2);
  // A category narrows the brand's products.
  const stationery = pills.getByRole('button', { name: /^Stationery/ });
  await stationery.click();
  await expect(stationery).toHaveAttribute('aria-pressed', 'true');
  await expect(grid.locator('article')).toHaveCount(1);
  await expect(grid).toContainText('Blue Ball Pen');

  // The product page links to its brand, and names it in the structured data.
  await page.goto('/products/blue-ball-pen');
  await expect(page.locator('main').getByRole('link', { name: 'Dollar' })).toHaveAttribute('href', '/brands/dollar');
  const schema = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((text) => JSON.parse(text)).flat();
  expect(schema.find((entry) => entry['@type'] === 'Product').brand).toEqual({ '@type': 'Brand', name: 'Dollar' });

  // A search naming the brand finds its products and points to its page.
  await page.goto('/products?search=dollar');
  await expect(page.getByText('A brand matches your search')).toBeVisible();
  await expect(page.locator('main [data-view] article')).toHaveCount(2);
  await page.getByRole('status').filter({ hasText: 'A brand matches your search' }).getByRole('link', { name: 'Dollar' }).click();
  await expect(page).toHaveURL('/brands/dollar');

  // The full product list offers the brands; the sitemap lists the brand's page.
  await page.goto('/products');
  await expect(page.getByRole('navigation', { name: 'Shop by brand' }).getByRole('link', { name: 'Dollar' })).toBeVisible();
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('/brands/dollar');
  expect(sitemap).not.toContain('/brands/piano');

  // An unknown brand is a 404.
  expect((await request.get('/brands/no-such-brand')).status()).toBe(404);
});

test('brand pages fit phones and read well', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of ['/brands', '/brands/dollar']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(await fitsWidth(page), path).toBe(true);
    expect(await contrastProblems(page), path).toEqual([]);
  }
});

test('a brand on a product is not deleted; stock managers and visitors cannot manage brands', async ({ request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const refused = await request.delete(`/api/brands/${dollar}`, { headers: admin });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).message).toBe('This brand is on 2 products. Choose another brand for them first.');

  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const stock = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  expect((await request.post('/api/brands', { headers: stock, data: { brand: { name: 'Nope' } } })).status()).toBe(403);
  expect((await request.post('/api/brands', { data: { brand: { name: 'Nope' } } })).status()).toBe(401);
  expect((await request.put(`/api/brands/${dollar}`, { data: { brand: { name: 'Hacked' } } })).status()).toBe(401);

  // Renamed: a new slug; the products follow.
  const renamed = await request.put(`/api/brands/${dollar}`, { headers: admin, data: { brand: { name: 'Dollar Pens' } } });
  expect(await renamed.json()).toMatchObject({ name: 'Dollar Pens', slug: 'dollar-pens', productCount: 2 });
  // Taken off its products, it can go. A deleted (archived) product doesn't hold it: it loses the brand.
  await updateProduct(request, 1, { 'product[brand_id]': '' });
  expect((await request.delete('/api/products/7', { headers: admin })).status()).toBe(200);
  expect((await request.delete(`/api/brands/${dollar}`, { headers: admin })).status()).toBe(204);
  const ownerLogin = await request.post('/api/admin/login', { data: { username: ACCOUNTS.superAdmin.username, password: ACCOUNTS.superAdmin.password } });
  const owner = { Authorization: `Bearer ${((await ownerLogin.json()) as { token: string }).token}` };
  expect((await request.post('/api/admin/archive/products/7/restore', { headers: owner })).status()).toBe(200);
  expect((await (await request.get('/api/products/7')).json()).brand).toBeUndefined();
});
