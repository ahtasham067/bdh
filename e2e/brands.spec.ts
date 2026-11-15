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

test('the header search suggests the brand, with its categories', async ({ page }) => {
  await page.goto('/');
  const search = page.locator('input[aria-label="Search products"]:visible').first();
  await search.fill('doll');
  const brands = page.getByRole('region', { name: 'Brands' });
  await expect(brands.getByRole('link', { name: 'Dollar' })).toHaveAttribute('href', '/brands/dollar');
  await expect(brands).toContainText('2 products');
  const categories = brands.getByRole('list', { name: 'Dollar categories' });
  await expect(categories.getByRole('link', { name: 'Stationery' })).toHaveAttribute('href', '/brands/dollar?category=Stationery');
  // A category of the brand opens its page narrowed to that category.
  await categories.getByRole('link', { name: 'Stationery' }).click();
  await expect(page).toHaveURL('/brands/dollar?category=Stationery');
  await expect(page.getByRole('group', { name: 'Dollar by category' }).getByRole('button', { name: /^Stationery/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('main [data-view] article')).toHaveCount(1);
  // The search results page names the brand's categories too.
  await page.goto('/products?search=dollar');
  await expect(page.getByRole('list', { name: 'Dollar categories' }).getByRole('link', { name: /General Store/ })).toHaveAttribute(
    'href',
    '/brands/dollar?category=General%20Store',
  );
});

test('product cards link to their brand', async ({ page }) => {
  await page.goto('/categories/stationery');
  const card = page.locator('main [data-view] article').filter({ hasText: 'Blue Ball Pen' });
  await expect(card.getByRole('link', { name: 'Dollar', exact: true })).toHaveAttribute('href', '/brands/dollar');
  // A product without a brand shows none.
  const other = page.locator('main [data-view] article').filter({ hasNotText: 'Blue Ball Pen' }).first();
  await expect(other.locator('a[href^="/brands/"]')).toHaveCount(0);
});

test('sort and price filters narrow a brand page, and stay in the address', async ({ page }) => {
  await page.goto('/brands/dollar');
  const grid = page.locator('main [data-view]');
  await page.getByLabel('Sort by').selectOption('price_asc');
  await expect(page).toHaveURL('/brands/dollar?sort=price_asc');
  await expect(grid.locator('article h3').first()).toHaveText('Eraser');
  await page.getByLabel('Sort by').selectOption('price_desc');
  await expect(grid.locator('article h3').first()).toHaveText('Blue Ball Pen');

  await page.getByLabel('Lowest price').fill('30');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page).toHaveURL('/brands/dollar?sort=price_desc&min=30');
  await expect(grid.locator('article')).toHaveCount(1);
  // The server reads the same address: a reload (or a shared link) shows the same list.
  await page.reload();
  await expect(page.getByLabel('Sort by')).toHaveValue('price_desc');
  await expect(page.getByLabel('Lowest price')).toHaveValue('30');
  await expect(grid.locator('article')).toHaveCount(1);

  // Given the wrong way round (30 to 25), the range is read as 25 to 30: nothing of Dollar's costs that.
  await page.getByLabel('Highest price').fill('25');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('No products found in this price range')).toBeVisible();
  await expect(page.getByLabel('Lowest price')).toHaveValue('25');
  await expect(page.getByLabel('Highest price')).toHaveValue('30');
  await page.getByRole('button', { name: 'Clear price' }).click();
  await expect(grid.locator('article')).toHaveCount(2);
  await page.getByLabel('Lowest price').fill('abc');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter prices in rupees, like 50 or 120.50.' })).toBeVisible();

  // A narrowed list isn't indexed; its canonical is the brand's page.
  await page.goto('/brands/dollar?sort=name');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/brands\/dollar$/);
  // The same filters on a category page and the full list.
  await page.goto('/products?sort=price_asc&max=25');
  await expect(page.getByLabel('Sort by')).toHaveValue('price_asc');
  for (const price of await page.locator('main [data-view] article').allTextContents()) expect(price).not.toContain('₨50');
});

test('a switched-off brand disappears from the shop; its products stay on sale', async ({ page, request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/brands');
  await page.getByRole('switch', { name: 'Dollar shown to customers' }).click();
  await expect(page.getByText('Dollar is off: customers no longer see it.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Brands' })).toContainText('Inactive');

  expect((await request.get('/brands/dollar')).status()).toBe(404);
  expect((await request.get('/api/brands/dollar')).status()).toBe(404);
  const listed = (await (await request.get('/api/brands')).json()) as { slug: string }[];
  expect(listed.map((brand) => brand.slug)).not.toContain('dollar');
  // Admins still list it, and its products keep it for the product form.
  const all = (await (await request.get('/api/brands', { headers: admin })).json()) as { slug: string; active: boolean }[];
  expect(all.find((brand) => brand.slug === 'dollar')?.active).toBe(false);
  expect((await (await request.get('/api/products/1', { headers: admin })).json()).brand).toMatchObject({ slug: 'dollar', active: false });
  // Customers see the product without a brand, and searching the brand's name finds nothing of it.
  expect((await (await request.get('/api/products/1')).json()).brand).toBeUndefined();
  expect((await (await request.get('/api/products?search=dollar')).json()).products).toEqual([]);
  expect((await (await request.get('/api/products?brand=dollar')).json()).products).toEqual([]);
  expect(await (await request.get('/api/brands?search=doll')).json()).toEqual([]);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).not.toContain('/brands/dollar');
  const product = await request.get('/products/blue-ball-pen');
  expect(product.status()).toBe(200);
  expect(await product.text()).not.toContain('/brands/dollar');

  // Switched on again: everything is back.
  await page.getByRole('switch', { name: 'Dollar shown to customers' }).click();
  await expect(page.getByText('Dollar is on: customers see its page again.')).toBeVisible();
  expect((await request.get('/brands/dollar')).status()).toBe(200);
});

test('brand names with special characters get clean addresses; /brand/ redirects', async ({ request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const made: { name: string; slug: string }[] = [];
  for (const name of ['M&G', "Dollar's Best", 'قلم ہاؤس', 'Café Crème']) {
    const response = await request.post('/api/brands', { headers: admin, data: { brand: { name } } });
    expect(response.status(), name).toBe(201);
    made.push(await response.json());
  }
  expect(made.map((brand) => brand.slug)).toEqual(['m-and-g', 'dollars-best', 'قلم-ہاؤس', 'cafe-creme']);
  // Each page opens (no products yet: said so, and not indexed).
  for (const brand of made) {
    const response = await request.get(`/brands/${encodeURIComponent(brand.slug)}`);
    expect(response.status(), brand.name).toBe(200);
    const html = await response.text();
    expect(html).toContain('noindex');
    expect(html).toContain('products on sale right now');
  }
  // A script tag in a name is stored as text and shown as text.
  const sneaky = await request.post('/api/brands', { headers: admin, data: { brand: { name: '<script>alert(1)</script>' } } });
  expect(sneaky.status()).toBe(201);
  const sneakyBrand = await sneaky.json();
  const page = await (await request.get(`/brands/${encodeURIComponent(sneakyBrand.slug)}`)).text();
  expect(page).not.toContain('<script>alert(1)</script>');
  for (const brand of [...made, sneakyBrand])
    expect((await request.delete(`/api/brands/${(brand as { id: number }).id}`, { headers: admin })).status()).toBe(204);

  // The singular address people type lands on the brand's page.
  const redirect = await request.get('/brand/dollar', { maxRedirects: 0 });
  expect(redirect.status()).toBe(308);
  expect(redirect.headers()['location']).toBe('/brands/dollar');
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
