import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { adminToken, resetData, watchConsole } from './support';

// Search scoped by category and brand (lib/listing-query.ts, app/products/products-client.tsx): a
// category, a brand and the search text narrow the list together (AND), on the server; the chosen
// filters show as chips, each removable, with "Clear filters"; everything lives in the address, so a
// reload and Back keep it; unknown or hostile values in the address are ignored or shown as text. The
// header's "Search in" runs a search in one category or one brand, and its suggestions keep to it.
// Phones keep the filters behind a "Filters" button.
//
// Data: the seed's products, with Dollar on Blue Ball Pen (1, Stationery), Marker Set (5, Stationery)
// and Eraser (7, General Store), and Piano on Pen 100% Recycled (15, Stationery).
test.describe.configure({ mode: 'serial' });
test.afterAll(resetData);

test.beforeAll(async ({ playwright }, testInfo) => {
  await resetData();
  const request = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const ids: Record<string, number> = {};
  for (const name of ['Dollar', 'Piano']) {
    const response = await request.post('/api/brands', { headers: admin, data: { brand: { name } } });
    expect(response.ok(), await response.text()).toBe(true);
    ids[name] = ((await response.json()) as { id: number }).id;
  }
  for (const [product, brand] of [
    [1, 'Dollar'],
    [5, 'Dollar'],
    [7, 'Dollar'],
    [15, 'Piano'],
  ] as const) {
    const response = await request.put(`/api/products/${product}`, { headers: admin, multipart: { 'product[brand_id]': String(ids[brand]) } });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await request.dispose();
});

/** The names of the products the API lists for a query (sorted). */
async function listed(request: APIRequestContext, query: string): Promise<string[]> {
  const response = await request.get(`/api/products?perPage=50&${query}`);
  expect(response.status(), query).toBe(200);
  const data = (await response.json()) as { products: { name: string }[] };
  return data.products.map((product) => product.name).sort();
}

const field = (page: Page) => page.getByRole('searchbox', { name: 'Filter products by name' });
const cards = (page: Page) => page.locator('main [data-view] article');
const chips = (page: Page) => page.getByRole('group', { name: 'Active filters' });

/** The product names on the page (sorted). */
async function shown(page: Page): Promise<string[]> {
  return (await cards(page).locator('h3').allTextContents()).map((name) => name.trim()).sort();
}

const PENS = ['Blue Ball Pen', 'Café Crème Pencil', 'Pen 100% Recycled', 'Price Match Pen'];

test('the API narrows by category, brand and search together, on the server', async ({ request }) => {
  const all = await listed(request, '');
  expect(all).toHaveLength(15);
  expect(await listed(request, 'search=pen')).toEqual(PENS);
  expect(await listed(request, 'category=General%20Store')).toEqual(['Eraser', 'Glue Stick', 'Sketch Pad', 'Stapler']);
  expect(await listed(request, 'brand=dollar')).toEqual(['Blue Ball Pen', 'Eraser', 'Marker Set']);
  expect(await listed(request, 'category=Stationery&brand=dollar')).toEqual(['Blue Ball Pen', 'Marker Set']);
  expect(await listed(request, 'category=Stationery&brand=dollar&search=pen')).toEqual(['Blue Ball Pen']);
  expect(await listed(request, 'category=Stationery&search=pen')).toEqual(PENS);
  // A brand with nothing in the category: nothing.
  expect(await listed(request, 'category=General%20Store&brand=piano')).toEqual([]);
  // A search naming a brand finds its products, still inside the category.
  expect(await listed(request, 'search=dollar')).toEqual(['Blue Ball Pen', 'Eraser', 'Marker Set']);
  expect(await listed(request, 'category=General%20Store&search=dollar')).toEqual(['Eraser']);
  // Each page is limited and counted.
  const page = (await (await request.get('/api/products?perPage=2&page=2&brand=dollar')).json()) as {
    products: unknown[];
    pagination: { totalCount: number; totalPages: number };
  };
  expect(page.products).toHaveLength(1);
  expect(page.pagination).toMatchObject({ totalCount: 3, totalPages: 2 });
});

test('hostile values are only ever text: nothing breaks, nothing leaks, nothing changes', async ({ request }) => {
  for (const query of [
    `search=${encodeURIComponent("' OR 1=1 --")}`,
    `search=${encodeURIComponent('pen"); drop table products; --')}`,
    `search=${encodeURIComponent('a,b),name.ilike.*')}`,
    `brand=${encodeURIComponent("dollar' OR '1'='1")}`,
    `brand=${encodeURIComponent('<script>alert(1)</script>')}`,
    'brand=dollar&brand=piano&search=pen&search=x',
  ]) {
    const names = await listed(request, query);
    expect(names.length, query).toBeLessThanOrEqual(1);
  }
  // An unknown category name filters nothing (the Rails rule the golden master keeps).
  expect(await listed(request, `category=${encodeURIComponent("Stationery' --")}`)).toHaveLength(15);
  // Every product is still there.
  expect(await listed(request, '')).toHaveLength(15);

  // The suggestions keep to a category or a brand, and to at most 20.
  const suggest = async (query: string) => {
    const response = await request.get(`/api/products/search?${query}`);
    expect(response.status(), query).toBe(200);
    return ((await response.json()) as { products: { name: string }[] }).products.map((product) => product.name).sort();
  };
  expect(await suggest('q=pen')).toEqual(PENS);
  expect(await suggest('q=pen&brand=dollar')).toEqual(['Blue Ball Pen']);
  expect(await suggest('q=pen&category=General%20Store')).toEqual([]);
  expect(await suggest('q=pen&brand=%3Cscript%3E')).toEqual(PENS);
  expect(await suggest('q=e&limit=2')).toHaveLength(2);
  expect(await suggest('q=e&limit=0')).toHaveLength(1);
  expect((await suggest('q=e&limit=100000')).length).toBeLessThanOrEqual(20);
});

test('search, category and brand combine as chips, live in the address, and come off one by one', async ({ page }) => {
  const problems = watchConsole(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/products');
  await expect(chips(page)).toHaveCount(0);

  // The search goes into the address once typing rests, and a reload keeps it.
  await field(page).fill('pen');
  await expect(page).toHaveURL('/products?search=pen');
  await expect.poll(() => shown(page)).toEqual(PENS);
  await expect(chips(page).getByRole('button', { name: 'Remove filter Search: pen' })).toBeVisible();
  await page.reload();
  await expect(field(page)).toHaveValue('pen');
  await expect.poll(() => shown(page)).toEqual(PENS);

  // A category keeps the search; a brand then narrows both.
  await page.getByRole('navigation', { name: 'Filter by category' }).getByRole('link', { name: 'Stationery' }).click();
  await expect(page).toHaveURL('/categories/stationery?search=pen');
  await expect(field(page)).toHaveValue('pen');
  await expect.poll(() => shown(page)).toEqual(PENS);
  await page
    .getByRole('navigation', { name: 'Filter by brand' })
    .getByRole('link', { name: /^Dollar/ })
    .click();
  await expect(page).toHaveURL('/categories/stationery?brand=dollar&search=pen');
  await expect.poll(() => shown(page)).toEqual(['Blue Ball Pen']);
  await expect(chips(page).getByRole('link', { name: 'Remove filter Category: Stationery' })).toBeVisible();
  await expect(chips(page).getByRole('link', { name: 'Remove filter Brand: Dollar' })).toBeVisible();
  await expect(chips(page).getByRole('button', { name: 'Remove filter Search: pen' })).toBeVisible();

  // Removing the brand keeps the rest; Back brings it again.
  await chips(page).getByRole('link', { name: 'Remove filter Brand: Dollar' }).click();
  await expect(page).toHaveURL('/categories/stationery?search=pen');
  await expect.poll(() => shown(page)).toEqual(PENS);
  await page.goBack();
  await expect(page).toHaveURL('/categories/stationery?brand=dollar&search=pen');
  await expect(field(page)).toHaveValue('pen');
  await expect.poll(() => shown(page)).toEqual(['Blue Ball Pen']);

  // Without the category: the brand's pens anywhere; without the search: all the brand's products.
  await chips(page).getByRole('link', { name: 'Remove filter Category: Stationery' }).click();
  await expect(page).toHaveURL('/products?brand=dollar&search=pen');
  await expect.poll(() => shown(page)).toEqual(['Blue Ball Pen']);
  await chips(page).getByRole('button', { name: 'Remove filter Search: pen' }).click();
  await expect(page).toHaveURL('/products?brand=dollar');
  await expect(field(page)).toHaveValue('');
  await expect.poll(() => shown(page)).toEqual(['Blue Ball Pen', 'Eraser', 'Marker Set']);

  // Clear filters: every product, an empty field, no chips.
  await field(page).fill('glue');
  await expect(page).toHaveURL('/products?brand=dollar&search=glue');
  await chips(page).getByRole('link', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL('/products');
  await expect(field(page)).toHaveValue('');
  await expect(chips(page)).toHaveCount(0);
  await expect(cards(page)).toHaveCount(15);
  expect(problems).toEqual([]);
});

test('a brand with nothing in the category: "No products found" with Clear filters', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/categories/general-store?brand=piano');
  await expect(page.locator('main')).toContainText('No Piano products in General Store');
  await expect(cards(page)).toHaveCount(0);
  await expect(chips(page).getByRole('link', { name: 'Remove filter Brand: Piano' })).toBeVisible();
  await page.locator('main').getByRole('link', { name: 'Clear filters' }).last().click();
  await expect(page).toHaveURL('/products');
  await expect(cards(page)).toHaveCount(15);
  // A search with no match says so too.
  await field(page).fill('zzz');
  await expect(page.locator('main')).toContainText('No products found matching your search');
  await expect(page.locator('main').getByRole('link', { name: 'Clear filters' })).toHaveCount(2);
  expect(problems).toEqual([]);
});

test('unknown and hostile values in the address are ignored or shown as text', async ({ page }) => {
  const problems = watchConsole(page);
  page.on('dialog', (dialog) => {
    problems.push(`dialog: ${dialog.message()}`);
    void dialog.dismiss();
  });
  // An unknown brand is ignored; a brand slug that can't be one too.
  for (const brand of ['no-such-brand', '<script>alert(1)</script>', "dollar' OR '1'='1"]) {
    await page.goto(`/products?brand=${encodeURIComponent(brand)}`);
    await expect(chips(page), brand).toHaveCount(0);
    await expect(cards(page), brand).toHaveCount(15);
  }
  // Markup in the search stays text; repeated values take the first; control characters go.
  const markup = '<img src=x onerror=alert(1)>';
  await page.goto(`/products?search=${encodeURIComponent(markup)}`);
  await expect(field(page)).toHaveValue(markup);
  await expect(chips(page)).toContainText(markup);
  await expect(page.locator('main img[src="x"]')).toHaveCount(0);
  await page.goto('/products?search=pen&search=zzz');
  await expect(field(page)).toHaveValue('pen');
  await expect.poll(() => shown(page)).toEqual(PENS);
  await page.goto('/products?search=pe%00n');
  await expect(field(page)).toHaveValue('pen');
  // An unknown category's page is a 404, as before.
  expect((await page.goto('/categories/no-such-category'))?.status()).toBe(404);
  expect(problems.filter((problem) => !problem.startsWith('/categories/no-such-category'))).toEqual([]);
});

test("a brand's page searches inside the brand, and its category chips combine", async ({ page }) => {
  const problems = watchConsole(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/brands/dollar');
  await field(page).fill('pen');
  await expect(page).toHaveURL('/brands/dollar?search=pen');
  await expect.poll(() => shown(page)).toEqual(['Blue Ball Pen']);
  await page.getByRole('button', { name: /^General Store/ }).click();
  await expect(page).toHaveURL('/brands/dollar?search=pen&category=General+Store');
  await expect(cards(page)).toHaveCount(0);
  await expect(chips(page).getByRole('button', { name: 'Remove filter Category: General Store' })).toBeVisible();
  await chips(page).getByRole('button', { name: 'Remove filter Category: General Store' }).click();
  await expect.poll(() => shown(page)).toEqual(['Blue Ball Pen']);
  // Leaving the brand keeps the search.
  await chips(page).getByRole('link', { name: 'Remove filter Brand: Dollar' }).click();
  await expect(page).toHaveURL('/products?search=pen');
  await expect.poll(() => shown(page)).toEqual(PENS);
  // A reload of a brand page with its search and category keeps both.
  await page.goto('/brands/dollar?category=Stationery&search=marker');
  await expect(field(page)).toHaveValue('marker');
  await expect.poll(() => shown(page)).toEqual(['Marker Set']);
  expect(problems).toEqual([]);
});

test('the header\'s "Search in" searches one category or one brand, suggestions included', async ({ page }) => {
  const problems = watchConsole(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const scope = page.getByRole('combobox', { name: 'Search in' });
  const input = page.getByRole('textbox', { name: 'Search products' });
  // The brands load when the list is reached for.
  await scope.focus();
  await expect(scope.locator('optgroup[label="Brands"] option')).toHaveText(['Dollar', 'Piano']);
  await expect(scope.locator('optgroup[label="Categories"] option')).toContainText(['General Store', 'Stationery']);

  await scope.selectOption('brand:dollar');
  await input.fill('pen');
  const suggestions = page.locator('header').getByRole('link', { name: /Blue Ball Pen/ });
  await expect(suggestions).toBeVisible();
  await expect(page.locator('header').getByRole('link', { name: /Price Match Pen/ })).toHaveCount(0);
  await expect(page.locator('header').getByRole('link', { name: 'View all results for “pen”' })).toHaveAttribute('href', '/brands/dollar?search=pen');
  await input.press('Enter');
  await expect(page).toHaveURL('/brands/dollar?search=pen');
  await expect.poll(() => shown(page)).toEqual(['Blue Ball Pen']);

  await scope.selectOption('category:General Store');
  await input.fill('pen');
  await input.press('Enter');
  await expect(page).toHaveURL('/categories/general-store?search=pen');
  await expect(page.locator('main')).toContainText('No products found matching your search');

  // Everything, as before.
  await scope.selectOption('');
  await input.fill('pen');
  await input.press('Enter');
  await expect(page).toHaveURL('/products?search=pen');
  await expect.poll(() => shown(page)).toEqual(PENS);
  expect(problems).toEqual([]);
});

for (const width of [360, 390, 768, 1024, 1440]) {
  test(`search and filters at ${width}px: Filters button on phones, 44px targets, no sideways scroll`, async ({ page }) => {
    const problems = watchConsole(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/categories/stationery?brand=dollar');
    const toggle = page.getByRole('button', { name: /^Filters/ });
    const categoryNav = page.getByRole('navigation', { name: 'Filter by category' });
    if (width < 1024) {
      // Closed at first, with the number of filters on it.
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toContainText('2');
      await expect(categoryNav).toBeHidden();
      await expect(page.getByLabel('Sort by')).toBeHidden();
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    } else {
      await expect(toggle).toBeHidden();
    }
    await expect(categoryNav).toBeVisible();
    await expect(page.getByLabel('Sort by')).toBeVisible();

    // The search runs inside the category and the brand.
    await field(page).fill('pen');
    await expect(page).toHaveURL('/categories/stationery?brand=dollar&search=pen');
    await expect.poll(() => shown(page)).toEqual(['Blue Ball Pen']);

    // Every chip and filter pill a 44px target; nothing wider than the screen.
    const heights = await page
      .locator('main')
      .getByRole('group', { name: 'Active filters' })
      .locator('a, button')
      .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
    expect(heights.length).toBe(4);
    for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    // A category pill keeps the brand and the search.
    await categoryNav.getByRole('link', { name: 'General Store' }).click();
    await expect(page).toHaveURL('/categories/general-store?brand=dollar&search=pen');
    await expect(cards(page)).toHaveCount(0);
    await expect(page.locator('main')).toContainText('No products found matching your search');
    expect(problems).toEqual([]);
  });
}
