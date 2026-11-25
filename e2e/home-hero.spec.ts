import { expect, test, type Page } from '@playwright/test';
import { resetData, showOnlyCategories } from './support';

// The home hero (DESIGN.md §7 "Home hero"): from 1024px the categories are two rows of 6 tiles above
// the banner, then "View all" (/categories); on phones and tablets two rows of tiles (6) under it. The banner keeps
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

test('from 1024: two rows of 6 tiles above the banner, then "View all" opens every category', async ({ page }) => {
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
    // The heading stays on one line beside "View all", and so does "Browse all products".
    const heading = (await panel.getByRole('heading', { name: 'Shop by category' }).boundingBox())!;
    expect(heading.height).toBeLessThan(44);
    const browse = (await panel.getByRole('link', { name: 'Browse all products' }).boundingBox())!;
    expect(Math.abs(browse.y + browse.height / 2 - (heading.y + heading.height / 2)), `${width}px`).toBeLessThanOrEqual(3);
  }
  const panel = await homeWith(page, 14, 1280);
  await panel.getByRole('link', { name: 'View all 14 categories' }).click();
  await expect(page).toHaveURL('/categories');
  await expect(page.getByRole('heading', { level: 1, name: 'All categories' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Categories' }).getByRole('listitem')).toHaveCount(14);
});

test('on phones and tablets: two rows of 3 tiles (one row of 6 from 768), then "View all"', async ({ page }) => {
  for (const width of [320, 390, 768]) {
    const panel = await homeWith(page, 11, width);
    await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(6);
    await expect(panel.getByRole('link', { name: 'View all 11 categories' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width}px`).toBe(true);
  }
});

test('"View all" shows only where categories are left out', async ({ page }) => {
  // 12: all of them from 1024, 6 of them on a phone.
  let panel = await homeWith(page, 12, 1280);
  await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(12);
  await expect(panel.getByRole('link', { name: /^View all/ })).toBeHidden();
  panel = await homeWith(page, 12, 390);
  await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(6);
  await expect(panel.getByRole('link', { name: 'View all 12 categories' })).toBeVisible();

  // 5: all of them everywhere.
  panel = await homeWith(page, 5, 1280);
  await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(5);
  await expect(panel.getByRole('link', { name: /^View all/ })).toBeHidden();
  panel = await homeWith(page, 5, 390);
  await expect(categoryLinks(panel).filter({ visible: true })).toHaveCount(5);
  await expect(panel.getByRole('link', { name: /^View all/ })).toBeHidden();
});

test('every category on the home page links to its page', async ({ page }) => {
  const panel = await homeWith(page, 14, 1280);
  const hrefs = await categoryLinks(panel).evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(hrefs).toEqual(NAMES.slice(0, 12).map((name) => `/categories/${name.toLowerCase().replace(/ /g, '-')}`));
});

/** `count` category names of every length: short ones, long phrases and very long single words. */
function manyNames(count: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const n = index + 1;
    if (n % 7 === 0) return `Extraordinarilylongcategorynamewithoutanyspaces${n}`;
    if (n % 5 === 0) return `Art and Craft Supplies for Schools, Colleges and Offices ${n}`;
    return `Category ${n}`;
  });
}

/** Nothing wider than the screen, and every tile's name inside its tile. */
async function expectNoOverflow(page: Page, what: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${what}: page scrolls sideways`).toBe(true);
  const spills = await page.locator('main li a').evaluateAll((links) =>
    links
      .filter((link) => link.getBoundingClientRect().width > 0)
      .flatMap((link) => {
        const box = link.getBoundingClientRect();
        return [...link.querySelectorAll('span')]
          .map((span) => span.getBoundingClientRect())
          .filter((inner) => inner.width > 0 && (inner.left < box.left - 1 || inner.right > box.right + 1))
          .map(() => link.textContent);
      }),
  );
  expect(spills, `${what}: text spills out of its tile`).toEqual([]);
}

test('3, 12, 40 and 100 categories: no sideways scroll, no spilled names, on phones, tablets and desktops', async ({ page }) => {
  test.setTimeout(240_000);
  for (const count of [3, 12, 40, 100]) {
    await showOnlyCategories(manyNames(count));
    for (const viewport of [
      { width: 360, height: 740 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      const what = `${count} categories at ${viewport.width}px`;
      await page.setViewportSize(viewport);
      await page.goto('/');
      const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Shop by category' }) });
      const limit = viewport.width >= 1024 ? 12 : 6;
      await expect(categoryLinks(panel).filter({ visible: true }), what).toHaveCount(Math.min(count, limit));
      await expect(panel.getByRole('link', { name: /^View all/ }), what).toBeVisible({ visible: count > limit });
      // The home page's category pills stop at 12 behind "+N more".
      const pills = page.getByRole('group', { name: 'Filter by category' });
      const more = count + 1 > 12;
      await expect(pills.getByRole('button').filter({ visible: true }), what).toHaveCount(Math.min(count + 1, 12) + (more ? 1 : 0));
      await expect(pills.getByRole('button', { name: /more$/ }), what).toHaveCount(more ? 1 : 0);
      await expectNoOverflow(page, `home, ${what}`);

      await page.goto('/categories');
      await expect(page.getByRole('region', { name: 'Categories' }).getByRole('listitem'), what).toHaveCount(count);
      await expectNoOverflow(page, `/categories, ${what}`);
    }
  }
  // Past 12, the list can be narrowed by name.
  await page.getByRole('searchbox', { name: 'Find a category' }).fill('category 9');
  await expect(page.getByRole('region', { name: 'Categories' }).getByRole('listitem')).toHaveCount(7);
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
  await expect(page.getByRole('heading', { level: 1, name: 'Return & Refund Policy' })).toBeVisible();
  const main = page.locator('main');
  for (const rule of [
    'Return an item within 14 days of delivery, or of buying it in our shop.',
    'The item must be unused and still in its original packaging.',
    'Show the order number of your online order, or the receipt from our shop.',
    'Opened or used consumables, such as ink, glue, refills, and pens or markers that have been tried.',
    'Choose another item, or get your money back.',
    'Message us on WhatsApp with your order number. Then bring the item to our shop, or we can collect it on our next visit.',
    // Refunds: the way it was paid, within 7 working days.
    'Paid cash on delivery or in our shop? We refund you in cash at our shop, or on our next visit.',
    'We refund the same card, account or wallet through PayFast, our payment provider.',
    'We make your refund within 7 working days of the item coming back to us, or of a paid order being cancelled before delivery.',
  ]) {
    await expect(main).toContainText(rule);
  }
  await expect(main.getByRole('link', { name: 'Message us on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\//);

  // The footer links to it from every page.
  await page.goto('/contact');
  await page.getByRole('navigation', { name: 'Help' }).getByRole('link', { name: 'Return & refund policy' }).click();
  await expect(page).toHaveURL('/return-policy');
});
