// Draws the site's icons from its logo mark, a white "BDH" on navy (lib/logo-mark.ts):
//   node scripts/pwa/icons.ts
// - public/icon.svg, favicon.ico (16, 32, 48), favicon-16x16.png, favicon-32x32.png,
//   apple-touch-icon.png and apple-icon.png (180), and safari-pinned-tab.svg (the letters alone):
//   the browser tab, the bookmark and the home-screen icons (app/layout.tsx links them).
// - public/icons/icon-192 / icon-512: the rounded tile, as browsers and desktops show it (purpose "any").
// - public/icons/icon-maskable-192 / -512: the navy to the edges, the letters inside the circle every
//   launcher's mask keeps (the central 80%), for Android's round and squircle icons.
// - public/icons/shortcut-*: the long-press shortcuts (Shop, Cart, My orders), white glyphs of the
//   site's icon set (components/ink/icons.tsx; the bag is lucide's) on navy.
// The files are committed; run it again only when the logo changes.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { MARK_NAVY as NAVY, markPath, markTile } from '../../lib/logo-mark.ts';

const PUBLIC = path.join(import.meta.dirname, '../../public');
const OUT = path.join(PUBLIC, 'icons');

const tile = (size: number, rounded = true) => markTile(size, { rounded });

// The letters reach about 25 units from the centre (the B's corners); at 0.82 scale that is within the
// 40% radius (25.6) of the safe zone every launcher's mask keeps.
const maskable = (size: number) => markTile(size, { rounded: false, scale: 0.82 });

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <!-- The site's logo mark: a white "BDH" on navy, drawn as strokes, since icons can't load web fonts. -->
  <rect width="64" height="64" rx="14" fill="${NAVY}"/>
  ${markPath()}
</svg>
`;

const PINNED_TAB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <!-- The logo's "BDH" in one color: Safari paints it with the mask-icon color. -->
  ${markPath('#000000')}
</svg>
`;

const GLYPHS: Record<string, string> = {
  shop: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  cart: '<path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/><circle cx="9.5" cy="20" r="1.3"/><circle cx="17" cy="20" r="1.3"/>',
  orders: '<path d="M9 3h6v3H9z"/><path d="M7 4.5H5v16h14v-16h-2"/><path d="M9 11h6M9 15h4"/>',
};

// A 24px glyph drawn 48px wide in the middle of 96: inside the safe zone when a launcher masks it round.
const shortcut = (glyph: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
  <rect width="96" height="96" fill="${NAVY}"/>
  <g transform="translate(24 24) scale(2)" fill="none" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${glyph}</g></svg>`;

const render = (svg: string) => sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();

async function save(file: string, data: Buffer | string) {
  await writeFile(path.join(PUBLIC, file), data);
  console.log(`public/${file}`);
}

/** An .ico holding PNG images (every current browser reads PNG-in-ICO). */
function ico(images: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

await mkdir(OUT, { recursive: true });
await save('icon.svg', ICON_SVG);
await save('safari-pinned-tab.svg', PINNED_TAB_SVG);
await save('favicon-16x16.png', await render(tile(16)));
await save('favicon-32x32.png', await render(tile(32)));
await save('favicon.ico', ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await render(tile(size)) })))));
// iOS rounds the corners itself: square tiles.
await save('apple-touch-icon.png', await render(tile(180, false)));
await save('apple-icon.png', await render(tile(180, false)));
for (const size of [192, 512]) {
  await save(`icons/icon-${size}.png`, await render(tile(size)));
  await save(`icons/icon-maskable-${size}.png`, await render(maskable(size)));
}
for (const [name, glyph] of Object.entries(GLYPHS)) await save(`icons/shortcut-${name}.png`, await render(shortcut(glyph)));
