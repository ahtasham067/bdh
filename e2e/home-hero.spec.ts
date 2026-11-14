import { expect, test, type Page } from '@playwright/test';
import { resetData, showOnlyCategories } from './support';

// The home hero (DESIGN.md §7 "Home hero"): from 1024px the categories are two rows of 6 tiles above
// the banner, then "See all"; on phones and tablets two rows of tiles (6) under it. The banner keeps
// its own height, with the return line under its buttons. The test sets the live categories in the
// database (the server renders them), so any number can be tried.
test.beforeAll(resetData);
test.afterAll(resetData);

const NAMES = [
  'Colors',
  'Paper',
  'Ink',
  'Markers',
  'Office Tools',
  'Note Books',
  'Pens',
  'Led Pencil',
  'Glue Sticks',
  'Ball Point',
  'Erasers',
  'Geometry',
  'Files',
  'Sharpeners',
];

async function homeWith(page: Page, count: number, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await showOnlyCategories(NAMES.slice(0, count));
  await page.goto('/');
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Shop by category' }) });
  await expect(panel.getByRole('link', { name: NAMES[0], exact: true })).toBeVisible();
  return panel;
}

function categoryLinks(panel: ReturnType<Page['locator']>) {
  return panel.getByRole('listitem').getByRole('link');
}

const banner = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { level: 1 }) });

test('from 1024: two rows of 6 tiles above the banner, then "See all" opens the rest', async ({ page }) => {
  for (const width of [1024, 1280, 1920]) {
    const panel = await homeWith(page, 14, width);
    const [list, card] = [(await panel.boundingBox())!, (await banner(page).boundingBox())!];
    // Above the banner, starting where it does.
    expect(list.y + list.height, `${width}px`).toBeLessThan(card.y);
    expect(Math.abs(list.x - card.x), `${width}px`).toBeLessThanOrEqual(1);
    // The banner keeps its own height.
    expect(card.height, `${width}px`).toBeLessThanOrEqual(500);
    const visible = categoryLinks(panel).filter({ visible: true });
    await expect(visible).toHaveCount(12);
    const rows = await visible.evaluateAll((links) => new Set(links.map((link) => Math.round(link.getBoundingClientRect().top))).size);
    expect(rows, `${width}px`).toBe(2);

    const seeAll = panel.getByRole('button', { name: 'See all 14 categories' });
    await expect(seeAll).toHaveAttribute('aria-expanded', 'false');
    await seeAll.click();
    await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(14);
    const seeLess = panel.getByRole('button', { name: 'See less' });
    await expect(seeLess).toHaveAttribute('aria-expanded', 'true');
    // The heading stays on one line beside it, and so does "Browse all products".
    const heading = (await panel.getByRole('heading', { name: 'Shop by category' }).boundingBox())!;
    expect(heading.height).toBeLessThan(44);
    const browse = (await panel.getByRole('link', { name: 'Browse all products' }).boundingBox())!;
    expect(Math.abs(browse.y + browse.height / 2 - (heading.y + heading.height / 2)), `${width}px`).toBeLessThanOrEqual(3);
    await seeLess.click();
    await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(12);
  }
});

test('on phones and tablets: two rows of 3 tiles (one row of 6 from 768), then "See all"', async ({ page }) => {
  for (const width of [320, 390, 768]) {
    const panel = await homeWith(page, 11, width);
    await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(6);
    await panel.getByRole('button', { name: 'See all 11 categories' }).click();
    await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(11);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width}px`).toBe(true);
  }
});

test('"See all" shows only where categories are hidden', async ({ page }) => {
  // 12: all of them from 1024, 6 of them on a phone.
  let panel = await homeWith(page, 12, 1280);
  await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(12);
  await expect(panel.getByRole('button', { name: /^See all/ })).toBeHidden();
  panel = await homeWith(page, 12, 390);
  await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(6);
  await expect(panel.getByRole('button', { name: 'See all 12 categories' })).toBeVisible();

  // 5: all of them everywhere.
  panel = await homeWith(page, 5, 1280);
  await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(5);
  await expect(panel.getByRole('button', { name: /^See all/ })).toBeHidden();
  panel = await homeWith(page, 5, 390);
  await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(5);
  await expect(panel.getByRole('button', { name: /^See all/ })).toBeHidden();
});

test('every category links to its page', async ({ page }) => {
  const panel = await homeWith(page, 14, 1280);
  await panel.getByRole('button', { name: 'See all 14 categories' }).click();
  const hrefs = await categoryLinks(panel).evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(hrefs).toEqual(NAMES.map((name) => `/categories/${name.toLowerCase().replace(/ /g, '-')}`));
});

test('the banner says how returns work and links to the return policy', async ({ page }) => {
  for (const width of [390, 1280]) {
    await homeWith(page, 11, width);
    const card = banner(page);
    await expect(card).toContainText('Not satisfied with your purchase? You can return eligible items according to our return policy.');
    // Nothing spills out of it.
    expect(await card.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
  }
  await banner(page).getByRole('link', { name: 'return policy' }).click();
  await expect(page).toHaveURL('/return-policy');
  await expect(page.getByRole('heading', { level: 1, name: 'Return Policy' })).toBeVisible();
  const main = page.locator('main');
  for (const rule of [
    'Return an item within 14 days of delivery, or of buying it in our shop.',
    'The item must be unused and still in its original packaging.',
    'Show the order number of your online order, or the receipt from our shop.',
    'Opened or used consumables, such as ink, glue, refills, and pens or markers that have been tried.',
    'Choose another item, or get your money back.',
    'Message us on WhatsApp with your order number. Then bring the item to our shop, or we can collect it on our next visit.',
  ]) {
    await expect(main).toContainText(rule);
  }
  await expect(main.getByRole('link', { name: 'Message us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//);

  // The footer links to it from every page.
  await page.goto('/contact');
  await page.getByRole('navigation', { name: 'Help' }).getByRole('link', { name: 'Return policy' }).click();
  await expect(page).toHaveURL('/return-policy');
});

test('above the hero, a slim strip says the shop sells online (home page only)', async ({ page }) => {
  for (const width of [320, 390, 1280]) {
    await homeWith(page, 11, width);
    const strip = page.locator('[data-online-only]');
    await expect(strip).toBeVisible();
    await expect(strip).toHaveText('Online Only Shop Your Favorite Products Online!');
    const [box, card] = [(await strip.boundingBox())!, (await banner(page).boundingBox())!];
    expect(box.y + box.height, `${width}px`).toBeLessThan(card.y);
    // Slim: one line from 640, two short ones on phones.
    expect(box.height, `${width}px`).toBeLessThanOrEqual(width < 640 ? 64 : 44);
    expect(await strip.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.goto('/products');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('[data-online-only]')).toHaveCount(0);
});
