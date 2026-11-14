import { expect, test, type Page } from '@playwright/test';
import { contrastProblems, fitsWidth, resetData } from './support';

// Products as cards or as a list, wherever products are listed (home, all products, a category,
// search results): the choice is the customer's, kept in a cookie and rendered by the server.
test.beforeAll(resetData);

const listing = (page: Page) => page.locator('main [data-view]');
const viewButton = (page: Page, name: 'Card view' | 'List view') => page.getByRole('group', { name: 'Show products as' }).getByRole('button', { name });
const cartLink = (page: Page) => page.locator('header').getByRole('link', { name: /^Cart, / });

test('cards by default; the list view sticks across the site and after a reload', async ({ page }) => {
  await page.goto('/products');
  await expect(listing(page)).toHaveAttribute('data-view', 'grid');
  await expect(viewButton(page, 'Card view')).toHaveAttribute('aria-pressed', 'true');

  await viewButton(page, 'List view').click();
  await expect(listing(page)).toHaveAttribute('data-view', 'list');
  await expect(viewButton(page, 'List view')).toHaveAttribute('aria-pressed', 'true');
  await expect(listing(page).locator('article[data-layout="list"]').first()).toBeVisible();

  for (const path of ['/categories/stationery', '/', '/products?search=pen']) {
    await page.goto(path);
    await expect(listing(page), path).toHaveAttribute('data-view', 'list');
    await expect(listing(page).locator('article').first()).toBeVisible();
  }
  await page.reload();
  await expect(listing(page)).toHaveAttribute('data-view', 'list');

  // Back to cards, on the home page this time.
  await page.goto('/');
  await viewButton(page, 'Card view').click();
  await expect(listing(page)).toHaveAttribute('data-view', 'grid');
  await page.goto('/products');
  await expect(listing(page)).toHaveAttribute('data-view', 'grid');
});

test('the server renders the saved view (no flash of cards)', async ({ request }) => {
  for (const path of ['/', '/products', '/categories/stationery']) {
    const listed = await (await request.get(path, { headers: { cookie: 'product_view=list' } })).text();
    expect(listed, path).toContain('data-view="list"');
    expect(listed, path).toContain('data-layout="list"');
    const cards = await (await request.get(path)).text();
    expect(cards, path).toContain('data-view="grid"');
  }
});

test('a list row adds to the cart and opens the size dialog like a card', async ({ page, context }) => {
  await context.addCookies([{ name: 'product_view', value: 'list', url: test.info().project.use.baseURL ?? 'http://127.0.0.1:3100' }]);
  await page.goto('/products');
  await expect(listing(page)).toHaveAttribute('data-view', 'list');

  const pen = listing(page).locator('article').filter({ hasText: 'Blue Ball Pen' });
  await pen.getByRole('button', { name: 'Add Blue Ball Pen to cart' }).click();
  await expect(pen.getByRole('button', { name: 'One more Blue Ball Pen' })).toBeVisible();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 1 item');
  await pen.getByRole('button', { name: 'One more Blue Ball Pen' }).click();
  await expect(cartLink(page)).toHaveAccessibleName('Cart, 2 items');

  await listing(page).getByRole('button', { name: 'Choose size for Marker Set' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('Marker Set');
});

test('both views fit phones and desktops, light and dark, and stay readable', async ({ browser }) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    const { baseURL, storageState } = test.info().project.use;
    const context = await browser.newContext({ colorScheme, baseURL, storageState });
    const page = await context.newPage();
    for (const view of ['grid', 'list'] as const) {
      await context.addCookies([{ name: 'product_view', value: view, url: test.info().project.use.baseURL ?? 'http://127.0.0.1:3100' }]);
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/products');
        await page.waitForLoadState('networkidle');
        await expect(listing(page)).toHaveAttribute('data-view', view);
        expect(await fitsWidth(page), `${view} ${colorScheme} ${width}px`).toBe(true);
        expect(await contrastProblems(page), `${view} ${colorScheme} ${width}px`).toEqual([]);
        await page.screenshot({ path: test.info().outputPath(`products-${view}-${colorScheme}-${width}.png`), fullPage: true });
      }
    }
    await context.close();
  }
});
