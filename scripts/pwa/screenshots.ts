/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// Takes the app's screenshots (the install dialog and app stores show them; app/manifest.ts lists
// them) from the live shop into public/screenshots/:
//   node scripts/pwa/screenshots.ts [--base https://www.example.com]
// Phones at 360×640 CSS pixels ×3 (1080×1920), computers at 1280×720 ×1.5 (1920×1080), in system
// Chrome. It only reads pages, and blocks the Meta Pixel and Vercel's analytics so these visits are
// not counted. The JPEGs are committed; run it again when the shop's look changes.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, type Browser } from 'playwright';
import { ORDER_TUTORIAL_SEEN_KEY } from '../../lib/order-tutorial.ts';

const { values } = parseArgs({ options: { base: { type: 'string', default: 'https://www.example.com' } } });
const BASE = values.base.replace(/\/+$/, '');
const OUT = path.join(import.meta.dirname, '../../public/screenshots');

const SHOTS: { file: string; page: string; phone: boolean; scrollTo?: string }[] = [
  { file: 'phone-home.jpg', page: '/', phone: true },
  // Scrolled to the products, and to the price and the add-to-cart button.
  // TODO(BDH): a category and a product of the live shop, once it has them (these are the seed data's).
  { file: 'phone-category.jpg', page: '/categories/stationery', phone: true, scrollTo: 'text=/^Showing \\d+ products/' },
  { file: 'phone-product.jpg', page: '/products/marker-set', phone: true, scrollTo: 'h1' },
  { file: 'desktop-home.jpg', page: '/', phone: false },
  { file: 'desktop-products.jpg', page: '/products', phone: false },
];

// components/ink/closure-notice.tsx (a component, which Node can't load): the day-off notice counts as
// seen for the shop's date.
const CLOSURE_NOTICE_KEY = 'closureNoticeSeen';
const SHOP_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());

const BLOCKED = /connect\.facebook\.net|facebook\.com|\/_vercel\//;

async function take(browser: Browser, shot: (typeof SHOTS)[number]) {
  const context = await browser.newContext({
    viewport: shot.phone ? { width: 360, height: 640 } : { width: 1280, height: 720 },
    deviceScaleFactor: shot.phone ? 3 : 1.5,
    isMobile: shot.phone,
    hasTouch: shot.phone,
    colorScheme: 'light',
    serviceWorkers: 'block',
  });
  await context.route(BLOCKED, (route) => route.abort());
  // The first-visit popup and the day-off notice count as seen, so they don't cover the shop.
  await context.addInitScript(
    ([tutorialKey, closureKey, date]) => {
      localStorage.setItem(tutorialKey, '1');
      localStorage.setItem(closureKey, date);
    },
    [ORDER_TUTORIAL_SEEN_KEY, CLOSURE_NOTICE_KEY, SHOP_DATE],
  );
  const page = await context.newPage();
  // 'load', not 'networkidle': the shop's pages keep a request or two going (the ordering status…).
  await page.goto(`${BASE}${shot.page}`, { waitUntil: 'load', timeout: 60_000 });
  // The photos in view loaded (lazy ones further down never start), the fonts in; at most 15 seconds.
  if (shot.scrollTo) {
    await page.locator(shot.scrollTo).first().evaluate((element) => window.scrollBy(0, element.getBoundingClientRect().top - 140));
  }
  await page.evaluate(() => document.fonts.ready);
  await page
    .waitForFunction(
      () =>
        [...document.images]
          .filter((image) => image.getBoundingClientRect().top < innerHeight && image.getBoundingClientRect().bottom > 0)
          .every((image) => image.complete),
      undefined,
      { timeout: 15_000 },
    )
    .catch(() => console.warn(`${shot.page}: a photo was still loading`));
  await page.waitForTimeout(2_000);
  await page.screenshot({ path: path.join(OUT, shot.file), type: 'jpeg', quality: 82 });
  console.log(`public/screenshots/${shot.file}`);
  await context.close();
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const shot of SHOTS) await take(browser, shot);
} finally {
  await browser.close();
}
