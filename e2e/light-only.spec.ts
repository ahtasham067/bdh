import { expect, test, type Page } from '@playwright/test';
import { contrastProblems, fitsWidth, resetData } from './support';

// The site is light only: no dark mode whatever the device is set to, no theme button, and colours
// that stay readable.
test.beforeAll(resetData);

// The storefront wears the pastel skin (app/theme-pastel.css): a baby-blue page.
const STORE_PAPER = 'rgb(220, 235, 247)';
// The admin keeps Emerald & Mint's paper (only its buttons take the pastel palette).
const ADMIN_PAPER = 'rgb(240, 245, 243)';

const hasDarkClass = (page: Page) => page.evaluate(() => document.documentElement.classList.contains('dark'));
const pageBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const colorScheme = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);

/** The main storefront pages, each loaded and settled (the cart and the wishlist with a product in them). */
async function visit(page: Page, path: string) {
  if (path === '/cart') {
    await page.goto('/products/blue-ball-pen');
    await page.locator('main').getByRole('button', { name: 'Add to cart' }).click();
  }
  if (path === '/wishlist') {
    // The server renders the heart as "Add to wishlist"; it reads the saved wishlist only once the page
    // is running, so ask the browser's storage, not the button's first look.
    await page.goto('/products/marker-set');
    await page.waitForLoadState('networkidle');
    const saved = await page.evaluate(() => (localStorage.getItem('wishlist') ?? '').includes('"marker-set"'));
    if (!saved) {
      await page.locator('main').getByRole('button', { name: 'Add to wishlist' }).click();
      await expect(page.locator('main').getByRole('button', { name: 'Remove from wishlist' })).toBeVisible();
    }
  }
  await page.goto(path);
  await page.waitForLoadState('networkidle');
}

const PAGES = [
  '/',
  '/products',
  '/categories/stationery',
  '/products/marker-set',
  '/products/geometry-box',
  '/cart',
  '/wishlist',
  '/login',
  '/register',
  '/contact',
  '/how-to-order',
  '/faq',
  '/shipping-policy',
  '/return-policy',
  '/privacy-policy',
  '/terms',
  '/account/delete',
];

test.describe('with the device set to dark', () => {
  test.use({ colorScheme: 'dark' });

  test('the storefront stays light, with no theme button and no errors while the page starts', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    page.on('pageerror', (error) => errors.push(error.message));
    for (const path of ['/', '/products', '/contact']) {
      await visit(page, path);
      expect(await hasDarkClass(page), path).toBe(false);
      expect(await pageBackground(page), path).toBe(STORE_PAPER);
      expect(await colorScheme(page), path).not.toContain('dark');
    }
    await expect(page.locator('header').getByRole('button', { name: /^Theme/ })).toHaveCount(0);
    expect(errors.filter((text) => /hydrat|did not match|theme/i.test(text))).toEqual([]);
  });

  test('the phone menu has no theme choices', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, '/');
    await page.getByRole('button', { name: 'Toggle menu' }).click();
    await expect(page.getByRole('navigation', { name: 'Mobile' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Theme' })).toHaveCount(0);
  });

  test('the admin stays light', async ({ page }) => {
    await page.goto('/admin/login');
    await page.waitForLoadState('networkidle');
    expect(await hasDarkClass(page)).toBe(false);
    expect(await pageBackground(page)).toBe(ADMIN_PAPER);
    await expect(page.locator('[data-skin]')).toHaveCount(0);
  });
});

test('every storefront page wears the pastel skin', async ({ page }) => {
  for (const path of ['/', '/products', '/contact', '/cart', '/login']) {
    await visit(page, path);
    expect(await pageBackground(page), path).toBe(STORE_PAPER);
    await expect(page.locator('[data-skin="pastel"]'), path).toHaveCount(1);
  }
});

test('every main page is readable (axe color contrast) and fits, at 1280 and 390 px', async ({ page }) => {
  // 28 page loads, each settled (the tutorial's YouTube player takes a while) and checked by axe:
  // more than the default minute when the whole suite runs at once.
  test.slow();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of PAGES) {
      await visit(page, path);
      expect(await contrastProblems(page), `${path} at ${width}px`).toEqual([]);
      expect(await fitsWidth(page), `${path} at ${width}px`).toBe(true);
    }
  }
});
