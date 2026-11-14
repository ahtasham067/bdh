// Draws the site's icons from its logo mark, a white "B" on navy (the pastel palette's navy):
//   node scripts/pwa/icons.ts
// - public/icon.svg, favicon.ico (16, 32, 48), favicon-16x16.png, favicon-32x32.png,
//   apple-touch-icon.png and apple-icon.png (180), and safari-pinned-tab.svg (the letter alone):
//   the browser tab, the bookmark and the home-screen icons (app/layout.tsx links them).
// - public/icons/icon-192 / icon-512: the rounded tile, as browsers and desktops show it (purpose "any").
// - public/icons/icon-maskable-192 / -512: the navy to the edges, the letter inside the circle every
//   launcher's mask keeps (the central 80%), for Android's round and squircle icons.
// - public/icons/shortcut-*: the long-press shortcuts (Shop, Cart, My orders), white glyphs of the
//   site's icon set (components/ink/icons.tsx; the bag is lucide's) on navy.
// The files are committed; run it again only when the logo changes.
// TODO(BDH): a placeholder mark until the shop's own logo is ready.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const PUBLIC = path.join(import.meta.dirname, '../../public');
const OUT = path.join(PUBLIC, 'icons');
const NAVY = '#1E2A78';

/** The "B" on a 64×64 grid, drawn as a shape: icons can't load web fonts. */
const LETTER_PATH =
  'M18 14H34C41 14 45 18 45 23.5C45 27 43.5 29.5 41 31C44.5 32.5 47 35.5 47 40C47 46 42.5 50 35 50H18Z' +
  'M25.5 20.5V28.5H33C35.8 28.5 37.5 27 37.5 24.5C37.5 22 35.8 20.5 33 20.5Z' +
  'M25.5 34.5V43.5H34C37.3 43.5 39.3 42 39.3 39C39.3 36 37.3 34.5 34 34.5Z';
const LETTER = `<path fill="#FFFFFF" fill-rule="evenodd" d="${LETTER_PATH}"/>`;

const tile = (size: number, rounded = true) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect width="64" height="64"${rounded ? ' rx="14"' : ''} fill="${NAVY}"/>${LETTER}</svg>`;

// The letter's corners reach 32% of the width from the centre at 0.9 scale, well inside the 40% radius of the safe zone.
const maskable = (size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
  <rect width="64" height="64" fill="${NAVY}"/><g transform="translate(32 32) scale(0.9) translate(-32 -32)">${LETTER}</g></svg>`;

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <!-- The site's logo mark: a white "B" on navy. The letter is drawn as a shape, since icons can't load web fonts. -->
  <rect width="64" height="64" rx="14" fill="${NAVY}"/>
  ${LETTER}
</svg>
`;

const PINNED_TAB_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <!-- The logo's "B" as one color: Safari fills it with the mask-icon color. -->
  <path fill-rule="evenodd" d="${LETTER_PATH}"/>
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
