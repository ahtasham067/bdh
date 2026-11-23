import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import manifest from '@/app/manifest';
import { offlinePageHtml } from '../offline-page';
import { APP_BACKGROUND_COLOR, APP_NAME, APP_THEME_COLOR, OFFLINE_PATH, serviceWorkerUrl } from '../pwa';
import { STORE_CONTACT } from '../store-contact';

const ROOT = path.join(__dirname, '../..');

/** A PNG's or JPEG's size in pixels, read from its header. */
function pixelSize(file: string): string {
  const bytes = readFileSync(file);
  if (bytes.readUInt32BE(0) === 0x89504e47) return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
  // JPEG: the frame header (SOF0…SOF3) holds height, then width.
  let at = 2;
  while (at < bytes.length) {
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xc3) return `${bytes.readUInt16BE(at + 7)}x${bytes.readUInt16BE(at + 5)}`;
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  throw new Error(`${file}: no size found`);
}

const app = manifest();

test('the manifest has what browsers and app stores ask for', () => {
  expect(app).toMatchObject({
    id: '/',
    name: APP_NAME,
    short_name: APP_NAME,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: APP_THEME_COLOR,
    background_color: APP_BACKGROUND_COLOR,
    categories: ['shopping'],
  });
  expect(app.description).toBeTruthy();
  // PNG icons of 192 and 512 pixels, for any use and masked by the launcher; never an .ico.
  for (const purpose of ['any', 'maskable'])
    for (const sizes of ['192x192', '512x512']) expect(app.icons).toContainEqual(expect.objectContaining({ sizes, purpose, type: 'image/png' }));
  expect(app.screenshots?.filter((shot) => shot.form_factor === 'narrow').length).toBeGreaterThanOrEqual(2);
  expect(app.screenshots?.filter((shot) => shot.form_factor === 'wide').length).toBeGreaterThanOrEqual(1);
});

test('every picture the manifest names is in public/, at the size it states', () => {
  const pictures = [...(app.icons ?? []), ...(app.screenshots ?? []), ...(app.shortcuts ?? []).flatMap((shortcut) => shortcut.icons ?? [])];
  expect(pictures.length).toBeGreaterThan(0);
  for (const picture of pictures) {
    const file = path.join(ROOT, 'public', picture.src);
    expect(existsSync(file)).toBe(true);
    expect(`${picture.src} ${pixelSize(file)}`).toBe(`${picture.src} ${picture.sizes}`);
  }
});

test('the shortcuts open pages the shop has', () => {
  expect(app.shortcuts?.map((shortcut) => shortcut.url)).toEqual(['/products', '/cart', '/orders']);
  for (const shortcut of app.shortcuts ?? []) expect(existsSync(path.join(ROOT, 'app', shortcut.url, 'page.tsx'))).toBe(true);
});

test('the service worker’s address carries the build, so a deployment updates it', () => {
  expect(serviceWorkerUrl('3f2a9c1b0d4e')).toBe('/sw.js?v=3f2a9c1b0d4e');
  expect(serviceWorkerUrl(' a b ')).toBe('/sw.js?v=a%20b');
  expect(serviceWorkerUrl(undefined)).toBe('/sw.js?v=dev');
  expect(serviceWorkerUrl('')).toBe('/sw.js?v=dev');
});

test('the service worker shows the offline page, and leaves private pages and the API alone', () => {
  const worker = readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  expect(worker).toContain(`const OFFLINE_URL = '${OFFLINE_PATH}'`);
  const privatePages = new RegExp(worker.match(/const PRIVATE = \/(.+)\/;/)?.[1] ?? 'missing');
  for (const pathname of [
    '/api/orders',
    '/admin',
    '/admin/orders/3',
    '/cart',
    '/checkout',
    '/login',
    '/register',
    '/orders',
    '/order-confirmation/12',
    '/wishlist',
    '/reset-password',
    '/change-password',
    '/account/delete',
    '/_vercel/insights/script.js',
  ])
    expect(`${pathname} ${privatePages.test(pathname)}`).toBe(`${pathname} true`);
  for (const pathname of ['/', '/products', '/products/blue-ball-pen', '/categories/pens', '/contact', '/orders-guide', '/cartoon'])
    expect(`${pathname} ${privatePages.test(pathname)}`).toBe(`${pathname} false`);
});

describe('the offline page', () => {
  const html = offlinePageHtml();

  test('says what happened and offers the shop’s phone and WhatsApp', () => {
    expect(html).toContain('<h1>You’re offline</h1>');
    expect(html).toContain('Check your internet and try again.');
    expect(html).toContain(`href="${STORE_CONTACT.phoneHref}"`);
    expect(html).toContain(STORE_CONTACT.phoneDisplay);
    expect(html).toContain(`href="${STORE_CONTACT.whatsappUrl}"`);
    expect(html).toContain('onclick="location.reload()"');
    expect(html).toContain("addEventListener('online'");
  });

  test('needs nothing else from the network, and stays out of search results', () => {
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+stylesheet|<img /);
    expect(html).toContain('<meta name="robots" content="noindex">');
  });
});
