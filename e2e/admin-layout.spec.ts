import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, loginAdmin, resetData } from './support';

// The admin's sidebar menu: every section reachable, the current one marked, old dashboard tab links
// redirected; on a phone, a menu button opens it as a sheet, and no admin page scrolls sideways.
test.beforeAll(resetData);

const PAGES = [
  { link: 'Dashboard', path: '/admin/dashboard', heading: 'Dashboard' },
  { link: 'Products', path: '/admin/products', heading: 'Products' },
  { link: 'Categories', path: '/admin/categories', heading: 'Categories' },
  { link: 'Orders', path: '/admin/orders', heading: 'Orders' },
  { link: 'New manual order', path: '/admin/orders/new', heading: 'New manual order' },
  { link: 'Import / Export', path: '/admin/import-export', heading: 'Import / Export' },
  { link: 'Settings', path: '/admin/settings', heading: 'Settings' },
  { link: 'Delivery charges (Leopards)', path: '/admin/delivery-charges', heading: 'Delivery charges (Leopards)' },
  { link: 'Delivery times', path: '/admin/delivery-times', heading: 'Delivery times' },
  { link: 'Days off', path: '/admin/days-off', heading: 'Days off' },
];

const menu = (page: Page) => page.getByRole('navigation', { name: 'Admin menu' });

async function overflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test('the sidebar reaches every section and marks the current one', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  for (const entry of PAGES) {
    await menu(page).getByRole('link', { name: entry.link, exact: true }).click();
    await expect(page).toHaveURL(entry.path);
    await expect(page.getByRole('heading', { level: 1, name: entry.heading, exact: true })).toBeVisible();
    await expect(menu(page).getByRole('link', { name: entry.link, exact: true })).toHaveAttribute('aria-current', 'page');
    expect(await overflow(page), entry.path).toBeLessThanOrEqual(0);
  }
  // A product's page belongs to Products.
  await page.goto('/admin/products/1');
  await expect(menu(page).getByRole('link', { name: 'Products', exact: true })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/admin/login');
});

test('old dashboard tab links open the pages they became', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  for (const [tab, path] of [
    ['products', '/admin/products'],
    ['categories', '/admin/categories'],
    ['orders', '/admin/orders'],
  ]) {
    await page.goto(`/admin/dashboard?tab=${tab}`);
    await expect(page).toHaveURL(path);
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a menu button opens the sidebar as a sheet; pages fit the screen', async ({ page }) => {
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    // The sidebar is closed: only the top bar's menu button shows.
    await expect(page.getByRole('link', { name: 'Import / Export' })).toBeHidden();
    const open = page.getByRole('button', { name: 'Open the admin menu' });
    const box = (await open.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    await open.click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('link', { name: 'Import / Export' }).click();
    await expect(page).toHaveURL('/admin/import-export');
    await expect(sheet).toBeHidden();

    for (const entry of PAGES) {
      await page.goto(entry.path);
      await expect(page.getByRole('heading', { level: 1, name: entry.heading, exact: true })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await overflow(page), entry.path).toBeLessThanOrEqual(0);
    }
    // The product form with sizes, too.
    await page.goto('/admin/products/5');
    await expect(page.getByRole('heading', { level: 3, name: 'Small' })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
});

test('the product form: basic information, variants, then stock and pricing, a card per size', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/new');
  await expect(page.locator('form h2')).toHaveText(['Basic information', 'Variants', 'Stock & pricing']);
  // Without sizes, stock and prices are the product's own.
  await expect(page.locator('#stock')).toBeVisible();
  await expect(page.locator('#product-price')).toBeVisible();

  // With sizes: named and priced in Variants, a card each in Stock & pricing, which opens and closes.
  await page.getByRole('switch', { name: 'Comes in sizes' }).click();
  await page.getByRole('listitem', { name: 'Size 1', exact: true }).getByLabel('Size', { exact: true }).fill('Small');
  await page.getByRole('button', { name: 'Add size' }).click();
  await page.getByRole('listitem', { name: 'Size 2', exact: true }).getByLabel('Size', { exact: true }).fill('Large');
  await page.getByRole('listitem', { name: 'Size "Large"', exact: true }).getByLabel('Price (₨)').fill('40');
  await expect(page.locator('#stock')).toHaveCount(0);
  const small = page.getByRole('listitem', { name: 'Stock and prices of Size "Small"' });
  const large = page.getByRole('listitem', { name: 'Stock and prices of Size "Large"' });
  await large.getByLabel('Stock (pieces)').fill('8');
  await large.getByRole('button', { name: /^Large/ }).click();
  await expect(large.getByRole('button', { name: /^Large/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(large.getByLabel('Stock (pieces)')).toHaveCount(0);
  await expect(large).toContainText('8 pieces · single ₨40');
  await page.getByRole('button', { name: 'Close all sizes' }).click();
  await expect(small.getByLabel('Stock (pieces)')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open all sizes' }).click();
  await expect(large.getByLabel('Stock (pieces)')).toHaveValue('8');

  // A closed size with a problem opens itself, marked.
  await small.getByRole('button', { name: /^Small/ }).click();
  await expect(small.getByLabel('Stock (pieces)')).toHaveCount(0);
  await page.locator('#name').fill('E2E Form Layout');
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Size "Small": enter the stock (0 or more pieces).');
  await expect(small).toHaveClass(/border-sale/);
  await expect(small.getByLabel('Stock (pieces)')).toBeVisible();
});

test('the product form on a phone: one column, Save always in reach, nothing sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/5');
  await expect(page.locator('#name')).toHaveValue('Marker Set');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeInViewport();
  await page.getByRole('listitem', { name: 'Stock and prices of Size "Medium"' }).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeInViewport();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});
