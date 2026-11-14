// Draws the default share image (public/og-default-image.jpg, 1200 × 630), the card that shows when
// a page without a photo of its own is shared:
//   node scripts/pwa/og-image.ts
// The shop's name and tagline (lib/brand.ts) in the pastel palette, set in Nunito from Google Fonts,
// drawn by the system Chrome (as Playwright runs it). The JPEG is committed; run it again when the
// name or the look changes.
// TODO(BDH): a placeholder until the shop's own artwork is ready.
import path from 'node:path';
import { chromium } from 'playwright';
import { BRAND } from '../../lib/brand.ts';

const OUT = path.join(import.meta.dirname, '../../public/og-default-image.jpg');

const LETTER_PATH =
  'M18 14H34C41 14 45 18 45 23.5C45 27 43.5 29.5 41 31C44.5 32.5 47 35.5 47 40C47 46 42.5 50 35 50H18Z' +
  'M25.5 20.5V28.5H33C35.8 28.5 37.5 27 37.5 24.5C37.5 22 35.8 20.5 33 20.5Z' +
  'M25.5 34.5V43.5H34C37.3 43.5 39.3 42 39.3 39C39.3 36 37.3 34.5 34 34.5Z';

const html = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@600;800;900&display=block" rel="stylesheet">
<style>
  html, body { margin: 0; }
  body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: #DCEBF7; font-family: 'Nunito', sans-serif; color: #1E2A78; }
  .blob { position: absolute; border-radius: 50%; }
  .card { position: absolute; inset: 56px; border-radius: 44px; background: #FADADD; box-shadow: 0 24px 48px -24px rgb(30 42 120 / .35); padding: 64px 72px; box-sizing: border-box; overflow: hidden; }
  .tile { width: 112px; height: 112px; }
  h1 { margin: 40px 0 0; font-size: 84px; font-weight: 900; letter-spacing: -0.02em; line-height: 1; position: relative; }
  p { margin: 18px 0 0; font-size: 34px; font-weight: 800; color: #2F3B86; position: relative; }
  .chips { position: absolute; left: 72px; bottom: 56px; display: flex; gap: 14px; }
  .chips span { padding: 12px 22px; border-radius: 999px; background: #FFFFFF; font-size: 22px; font-weight: 800; }
  .chips span:first-child { background: #FFE9A8; }
</style></head><body>
  <div class="card">
    <span class="blob" style="width:420px;height:420px;right:-90px;top:-120px;background:#FFFFFF;opacity:.9"></span>
    <span class="blob" style="width:220px;height:220px;right:180px;bottom:-110px;background:#FFE9A8"></span>
    <span class="blob" style="width:120px;height:120px;right:60px;bottom:90px;background:#DCEBF7"></span>
    <svg class="tile" viewBox="0 0 64 64" style="position:relative"><rect width="64" height="64" rx="14" fill="#1E2A78"/><path fill="#FFFFFF" fill-rule="evenodd" d="${LETTER_PATH}"/></svg>
    <h1>${BRAND.name}</h1>
    <p>${BRAND.tagline}</p>
    <div class="chips"><span>Same-day delivery</span><span>Cash on delivery</span><span>WhatsApp orders</span></div>
  </div>
</body></html>`;

const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL ?? 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(html, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: OUT, type: 'jpeg', quality: 90 });
await browser.close();
console.log('public/og-default-image.jpg');
