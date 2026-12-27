import { chromium, expect, test, type Page } from '@playwright/test';
import { ANDROID_PACKAGE, APP_NAME } from '../lib/pwa';
import { STORE_CONTACT } from '../lib/store-contact';

// The installable app (lib/pwa.ts): the manifest and its pictures, the service worker, its offline
// page, the Android app's asset links and the privacy policy Google Play asks for. The other files
// block the service worker (playwright.config.ts); here it runs as in a customer's browser.
test.use({ serviceWorkers: 'allow' });

/** The page, once the service worker controls it. */
async function controlled(page: Page, path = '/') {
  await page.goto(path);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

test('the manifest describes the app, and its icons, screenshots and shortcuts are there', async ({ request }) => {
  const response = await request.get('/manifest.webmanifest');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('application/manifest+json');
  const manifest = await response.json();
  expect(manifest).toMatchObject({ id: '/', name: APP_NAME, short_name: APP_NAME, start_url: '/', scope: '/', display: 'standalone' });

  const pictures: string[] = [
    ...manifest.icons.map((icon: { src: string }) => icon.src),
    ...manifest.screenshots.map((shot: { src: string }) => shot.src),
    ...manifest.shortcuts.flatMap((shortcut: { icons: { src: string }[] }) => shortcut.icons.map((icon) => icon.src)),
  ];
  for (const src of pictures) {
    const picture = await request.get(src);
    expect(picture.status(), src).toBe(200);
    expect(picture.headers()['content-type'], src).toMatch(/^image\//);
  }
  for (const { url } of manifest.shortcuts) expect((await request.get(url)).status(), url).toBe(200);
});

test('the service worker, the offline page and the asset links are served as what they are', async ({ request }) => {
  const worker = await request.get('/sw.js?v=test');
  expect(worker.status()).toBe(200);
  expect(worker.headers()['content-type']).toContain('application/javascript');
  expect(worker.headers()['cache-control']).toContain('no-store');
  expect(worker.headers()['content-security-policy']).toContain("connect-src 'self' https://res.cloudinary.com");

  const offline = await request.get('/offline');
  expect(offline.status()).toBe(200);
  expect(offline.headers()['x-robots-tag']).toBe('noindex');
  const html = await offline.text();
  expect(html).toContain('You’re offline');
  expect(html).toContain(STORE_CONTACT.phoneDisplay);

  const links = await request.get('/.well-known/assetlinks.json', { maxRedirects: 0 });
  expect(links.status()).toBe(200);
  expect(links.headers()['content-type']).toContain('application/json');
  // TODO(BDH): empty until the Android app is published; then a statement for ANDROID_PACKAGE.
  const statements = await links.json();
  expect(Array.isArray(statements)).toBe(true);
  for (const statement of statements) {
    expect(statement.relation).toEqual(['delegate_permission/common.handle_all_urls']);
    expect(statement.target.package_name).toBe(ANDROID_PACKAGE);
    for (const fingerprint of statement.target.sha256_cert_fingerprints) expect(fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  }
});

test('pages link the manifest, and Chrome finds nothing missing to install the app', async ({ baseURL, channel, headless }, testInfo) => {
  // Chrome never installs from a private window, which every test's context is: this one gets a profile.
  const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), { baseURL, channel, headless, serviceWorkers: 'allow' });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await controlled(page);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
    const cdp = await context.newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('without a connection a page shows the offline page with the shop’s number; back online, pages load as before', async ({ page, context }) => {
  await controlled(page);

  await context.setOffline(true);
  await page.goto('/products');
  const offline = page.getByRole('heading', { name: 'You’re offline' });
  await expect(offline).toBeVisible();
  await expect(page.getByRole('link', { name: `Call ${STORE_CONTACT.phoneDisplay}` })).toHaveAttribute('href', STORE_CONTACT.phoneHref);
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', STORE_CONTACT.whatsappUrl);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(offline).toBeVisible();

  // The page reloads by itself once the connection is back.
  await context.setOffline(false);
  await expect(page.getByRole('heading', { level: 1, name: 'Stationery & School Supplies in Sahiwal' })).toBeVisible();
});

test('with the service worker in control, redirects and missing pages answer as before', async ({ page }) => {
  await controlled(page);
  await page.goto('/products?category=Stationery');
  await expect(page).toHaveURL('/categories/stationery');
  await expect(page.getByRole('heading', { level: 1, name: 'Stationery' })).toBeVisible();
  expect((await page.goto('/products/no-such-product'))?.status()).toBe(404);
});

test('the service worker keeps the build’s files, never a page, the API or a customer’s own pages', async ({ page }) => {
  await controlled(page);
  for (const path of ['/products', '/products/marker-set', '/cart', '/checkout', '/login', '/orders', '/admin/login']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  await expect(page.getByRole('button', { name: /log in/i })).toBeVisible();
  await page.evaluate(() => fetch('/api/categories').then((response) => response.json()));

  const kept = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) urls.push(new URL(request.url).pathname);
    }
    return urls;
  });
  expect(kept).toContain('/offline');
  expect(kept.some((path) => path.startsWith('/_next/static/'))).toBe(true);
  const pages = ['/', '/products', '/products/marker-set', '/cart', '/checkout', '/login', '/orders', '/admin/login'];
  expect(kept.filter((path) => path.startsWith('/api/') || path.startsWith('/admin') || pages.includes(path))).toEqual([]);
});

test('the privacy policy is linked from the footer and names what is collected', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy policy' }).click();
  await expect(page).toHaveURL('/privacy-policy');
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
  for (const section of ['What you give us', 'Who else sees them', 'Your choices']) {
    await expect(page.getByRole('heading', { name: section })).toBeVisible();
  }
  await expect(page.getByRole('main')).toContainText('cash on delivery');
  // The mobile app's orders aren't reported to Meta, and crash reports go to Sentry (docs/plans/app-orders-no-meta.md).
  await expect(page.getByRole('main')).toContainText('Orders placed in our app from Google Play or the App Store are not reported to Meta for its ads');
  await expect(page.getByRole('main')).toContainText('Crash reports:');
  await expect(page.getByRole('main')).toContainText('Our server’s reports never carry your IP address, and Sentry is set not to store the app’s');
});
