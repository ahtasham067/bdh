import { expect, test, type Page } from '@playwright/test';
import { contrastProblems, fitsWidth, resetData } from './support';

// Dark mode on the storefront: the device's setting by default, a choice in the header (or the
// phone menu) that sticks, readable colors, and an admin that stays light.
test.beforeAll(resetData);

const PAPER_AT_NIGHT = 'rgb(11, 21, 18)';
const PAPER_BY_DAY = 'rgb(240, 245, 243)';
// The home page wears the pastel skin (app/theme-pastel.css): baby blue by day, navy at night.
const HOME_PAPER_AT_NIGHT = 'rgb(20, 27, 64)';
const HOME_PAPER_BY_DAY = 'rgb(220, 235, 247)';

const isDark = (page: Page) => page.evaluate(() => document.documentElement.classList.contains('dark'));
const pageBackground = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

/** The main storefront pages, each loaded and settled (the cart and the wishlist with a product in them). */
async function visit(page: Page, path: string) {
  if (path === '/cart') {
    await page.goto('/products/blue-ball-pen');
    await page.locator('main').getByRole('button', { name: 'Add to cart' }).click();
  }
  if (path === '/wishlist') {
    await page.goto('/products/marker-set');
    const add = page.locator('main').getByRole('button', { name: 'Add to wishlist' });
    if (await add.isVisible()) await add.click();
  }
  await page.goto(path);
  await page.waitForLoadState('networkidle');
}

const PAGES = ['/', '/products', '/categories/stationery', '/products/marker-set', '/products/geometry-box', '/cart', '/wishlist', '/login', '/register', '/contact', '/how-to-order', '/faq', '/return-policy', '/privacy-policy'];

test.describe('with the device set to dark', () => {
  test.use({ colorScheme: 'dark' });

  test('the storefront follows it, with no errors while the page starts', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    page.on('pageerror', (error) => errors.push(error.message));
    await visit(page, '/');
    expect(await isDark(page)).toBe(true);
    expect(await pageBackground(page)).toBe(HOME_PAPER_AT_NIGHT);
    await visit(page, '/products');
    expect(await pageBackground(page)).toBe(PAPER_AT_NIGHT);
    await expect(page.locator('header').getByRole('button', { name: 'Theme: Device setting' })).toBeVisible();
    expect(errors.filter((text) => /hydrat|did not match|theme/i.test(text))).toEqual([]);
  });

  test('every main page is readable (axe color contrast), at 1280 and 390 px', async ({ page }) => {
    // 20 page loads, each with an axe run and a full-page screenshot: more than the default minute
    // when the whole suite runs at once.
    test.slow();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of PAGES) {
        await visit(page, path);
        expect(await isDark(page)).toBe(true);
        expect(await contrastProblems(page), `${path} at ${width}px`).toEqual([]);
        expect(await fitsWidth(page), `${path} at ${width}px`).toBe(true);
        const name = path === '/' ? 'home' : path.slice(1).replace(/\//g, '-');
        await page.screenshot({ path: test.info().outputPath(`dark-${name}-${width}.png`), fullPage: true });
      }
    }
  });

  test('the product picker and the quick-add dialog at night', async ({ page }) => {
    await visit(page, '/products/marker-set');
    const main = page.locator('main');
    await main.getByRole('button', { name: /^Small/ }).click();
    await expect(main.getByRole('button', { name: /^Small/ })).toHaveAttribute('aria-pressed', 'true');
    expect(await contrastProblems(page)).toEqual([]);

    await visit(page, '/products');
    await page.getByRole('button', { name: 'Choose size for Marker Set' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: /^Small/ }).click();
    expect(await contrastProblems(page)).toEqual([]);
    await page.screenshot({ path: test.info().outputPath('dark-quick-add-dialog.png') });
  });

  test('the admin stays light', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('theme', 'dark'));
    await page.goto('/admin/login');
    await page.waitForLoadState('networkidle');
    expect(await isDark(page)).toBe(false);
    expect(await pageBackground(page)).toBe(PAPER_BY_DAY);
  });
});

test.describe('with the device set to light', () => {
  test.use({ colorScheme: 'light' });

  test('the header menu switches the theme, and the choice sticks', async ({ page }) => {
    await visit(page, '/products');
    expect(await isDark(page)).toBe(false);

    await page.locator('header').getByRole('button', { name: 'Theme: Device setting' }).click();
    await page.getByRole('menuitemradio', { name: 'Dark' }).click();
    expect(await isDark(page)).toBe(true);
    expect(await pageBackground(page)).toBe(PAPER_AT_NIGHT);
    await page.reload();
    expect(await isDark(page)).toBe(true);
    await expect(page.locator('header').getByRole('button', { name: 'Theme: Dark' })).toBeVisible();

    // Other pages follow, then back to light.
    await visit(page, '/contact');
    expect(await isDark(page)).toBe(true);
    await page.locator('header').getByRole('button', { name: 'Theme: Dark' }).click();
    await page.getByRole('menuitemradio', { name: 'Light' }).click();
    expect(await isDark(page)).toBe(false);
    await page.reload();
    expect(await isDark(page)).toBe(false);
  });

  test('the home page wears the pastel skin, the other pages Emerald & Mint', async ({ page }) => {
    await visit(page, '/');
    expect(await pageBackground(page)).toBe(HOME_PAPER_BY_DAY);
    await expect(page.locator('[data-skin="pastel"]')).toHaveCount(1);
    for (const path of ['/products', '/contact']) {
      await visit(page, path);
      expect(await pageBackground(page), path).toBe(PAPER_BY_DAY);
      await expect(page.locator('[data-skin]')).toHaveCount(0);
    }
  });

  test('on phones the choice is in the menu', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await visit(page, '/');
    await expect(page.locator('header').getByRole('button', { name: /^Theme/ })).toBeHidden();
    await page.getByRole('button', { name: 'Toggle menu' }).click();
    const choices = page.getByRole('group', { name: 'Theme' });
    await expect(choices.getByRole('button', { name: 'Device setting' })).toHaveAttribute('aria-pressed', 'true');
    await choices.getByRole('button', { name: 'Dark' }).click();
    expect(await isDark(page)).toBe(true);
    await expect(choices.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(await fitsWidth(page)).toBe(true);
  });

  test('light pages stay readable too', async ({ page }) => {
    // Each page settled (the tutorial's YouTube player takes a while) and checked: more than a minute.
    test.slow();
    for (const path of PAGES) {
      await visit(page, path);
      expect(await contrastProblems(page), path).toEqual([]);
    }
  });
});
