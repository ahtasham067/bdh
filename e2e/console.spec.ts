import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, loginAdmin, loginCustomer, resetData } from './support';

// The browser console stays clean on every page: no errors, no warnings, no uncaught exceptions.
// Two kinds of "Failed to load resource" are expected and left out: the seed data's made-up photo
// URLs (supabase/seed.sql: res.cloudinary.com/parity, cdn.example.com), and a not-found page's own
// 404, which the browser always reports.
test.beforeAll(resetData);

// The service worker (public/sw.js) runs as in a customer's browser, so its pages are checked too
// (blocked, Playwright logs its own refusal on every page).
test.use({ serviceWorkers: 'allow' });

const SEED_PHOTOS = /^https:\/\/(res\.cloudinary\.com\/parity\/|cdn\.example\.com\/)/;

function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return;
    const source = message.location().url;
    if (message.text().startsWith('Failed to load resource') && (SEED_PHOTOS.test(source) || source === page.url())) return;
    // Other sites' frames (the tutorial's YouTube player) log their own, and headless Chrome, with no
    // GPU, reports the player's WebGPU request: neither is the site's.
    if (source && new URL(source).origin !== new URL(page.url()).origin) return;
    if (message.text() === 'Failed to create WebGPU Context Provider') return;
    problems.push(`${new URL(page.url()).pathname}: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`${new URL(page.url()).pathname}: ${error.message}`));
  return problems;
}

async function visit(page: Page, paths: string[]) {
  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
}

const CART = [
  { id: 1, product_id: 1, name: 'Blue Ball Pen', price: 50, quantity: 2 },
  { id: 5, product_id: 5, name: 'Marker Set', price: 200, sizeId: 1, sizeName: 'Small', sizeCode: 'S', quantity: 1 },
];

test('a visitor sees no console errors, on a phone and a desktop', async ({ page }) => {
  test.slow();
  const problems = watchConsole(page);
  await page.addInitScript((cart) => localStorage.setItem('cart', JSON.stringify(cart)), CART);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await visit(page, [
      '/',
      '/products',
      '/categories/stationery',
      '/products/marker-set',
      '/products/blue-ball-pen',
      '/cart',
      '/wishlist',
      '/checkout',
      '/login',
      '/register',
      '/forgot-password',
      '/contact',
      '/how-to-order',
      '/return-policy',
      '/privacy-policy',
      // Not logged in: asks to log in, without a request the API would refuse.
      '/order-confirmation/1',
      '/no-such-page',
      '/products/no-such-product',
      '/categories/no-such-category',
    ]);
  }
  expect(problems).toEqual([]);
});

test('a customer sees no console errors', async ({ page }) => {
  const problems = watchConsole(page);
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password);
  await visit(page, ['/', '/products/marker-set', '/cart', '/checkout', '/orders', '/change-password', '/order-confirmation/1']);
  expect(problems).toEqual([]);
});

test('the admin sees no console errors', async ({ page }) => {
  test.slow();
  const problems = watchConsole(page);
  await loginAdmin(page, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password);
  await visit(page, [
    '/admin/dashboard',
    '/admin/products',
    '/admin/products/new',
    '/admin/products/5',
    '/admin/categories',
    '/admin/categories/new',
    '/admin/categories/1/edit',
    '/admin/orders',
    '/admin/orders/1',
    '/admin/orders/new',
    '/admin/settings',
    '/admin/deleted',
    '/admin/import-export',
  ]);
  expect(problems).toEqual([]);
});
