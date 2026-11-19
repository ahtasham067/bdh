import { expect, test, type Page } from '@playwright/test';
import { BRAND_STRIP_TIERS } from '../lib/brand-strip';
import { resetData, showBrands, watchConsole } from './support';

// "Shop by brand" on the home page (components/home/brand-strip.tsx), right above "Shop by category":
// the brands with products as chips, 4 on phones, 6 from 768, 8 from 1024, 10 from 1280, then one
// "+N more" chip to /brands with the right N at every width; no section at all without brands. CSS
// picks the chips, so the server's HTML is the same at every width (no shift, no hydration warning).
// /brands lists every one (a "Find a brand" field past 12) and says so when there are none. The test
// sets the brands in the database (the server renders them).
test.beforeAll(resetData);
test.afterAll(resetData);

const WIDTHS = [360, 390, 768, 1024, 1440];
const COUNTS = [0, 1, 3, 8, 12, 100];

/** How many chips a width shows (lib/brand-strip.ts). */
const shownAt = (width: number) => [...BRAND_STRIP_TIERS].reverse().find((tier) => width >= tier.minWidth)!.shown;

const strip = (page: Page) => page.getByRole('region', { name: 'Shop by brand' });

/** Nothing wider than the screen. */
async function expectNoSidewaysScroll(page: Page, what: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${what}: page scrolls sideways`).toBe(true);
}

test('the brand strip: 0, 1, 3, 8, 12 and 100 brands at 360, 390, 768, 1024 and 1440px', async ({ page }) => {
  test.setTimeout(300_000);
  const problems = watchConsole(page);
  for (const count of COUNTS) {
    await showBrands(count);
    for (const width of WIDTHS) {
      const what = `${count} brands at ${width}px`;
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Shop by category' }), what).toBeVisible();
      if (count === 0) {
        // No heading, no box: nothing at all.
        await expect(page.getByRole('heading', { name: 'Shop by brand' }), what).toHaveCount(0);
        await expect(page.locator('#home-brands'), what).toHaveCount(0);
        await expectNoSidewaysScroll(page, what);
        continue;
      }

      const shown = Math.min(count, shownAt(width));
      const more = count - shown;
      const chips = strip(page).getByRole('link', { name: /^Brand \d{3}$/ });
      await expect(chips, what).toHaveCount(shown);
      // The brand with the most products comes first, and opens its page.
      await expect(chips.first(), what).toHaveAttribute('href', '/brands/brand-001');

      const overflow = strip(page).getByRole('link', { name: /more brands?$/ });
      await expect(overflow, what).toHaveCount(more > 0 ? 1 : 0);
      if (more > 0) {
        await expect(overflow, what).toHaveAccessibleName(more === 1 ? 'View 1 more brand' : `View all ${more} more brands`);
        await expect(overflow, what).toHaveText(`+${more} more`);
        await expect(overflow, what).toHaveAttribute('href', '/brands');
      }

      // Right above "Shop by category": the next section, just below it.
      const placement = await page.evaluate(() => {
        const brands = document.getElementById('home-brands')!.closest('section')!;
        const categories = document.getElementById('home-categories')!.closest('section')!;
        const next = brands.nextElementSibling;
        return {
          adjacent: next === categories,
          gap: categories.getBoundingClientRect().top - brands.getBoundingClientRect().bottom,
        };
      });
      expect(placement.adjacent, `${what}: the strip is not followed by the categories`).toBe(true);
      expect(placement.gap, `${what}: the strip is not right above the categories`).toBeGreaterThanOrEqual(0);
      expect(placement.gap, `${what}: the strip is far from the categories`).toBeLessThan(40);

      // Every chip a 44px target, inside the screen, its name inside the pill.
      const boxes = await strip(page)
        .getByRole('link')
        .evaluateAll((links) =>
          links
            .filter((link) => link.getBoundingClientRect().width > 0)
            .map((link) => {
              const box = link.getBoundingClientRect();
              const text = link.querySelector('span')?.getBoundingClientRect() ?? box;
              return { name: link.textContent, height: box.height, left: box.left, right: box.right, textRight: text.right };
            }),
        );
      expect(boxes, what).toHaveLength(shown + (more > 0 ? 1 : 0));
      for (const box of boxes) {
        expect(box.height, `${what}: ${box.name} is shorter than 44px`).toBeGreaterThanOrEqual(44);
        expect(box.left, `${what}: ${box.name} starts off screen`).toBeGreaterThanOrEqual(0);
        expect(box.right, `${what}: ${box.name} ends off screen`).toBeLessThanOrEqual(width);
        expect(box.textRight, `${what}: ${box.name}'s name spills out`).toBeLessThanOrEqual(box.right + 1);
      }
      await expectNoSidewaysScroll(page, what);
    }
  }
  expect(problems, 'console errors or warnings').toEqual([]);
});

test('a chip opens its brand and "+N more" opens every brand; keyboard focus shows', async ({ page }) => {
  await showBrands(12);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const more = strip(page).getByRole('link', { name: 'View all 8 more brands' });
  await more.focus();
  await expect(more).toBeFocused();
  expect(await more.evaluate((link) => getComputedStyle(link).outlineStyle)).not.toBe('none');
  await more.click();
  await expect(page).toHaveURL('/brands');

  await page.goto('/');
  await strip(page).getByRole('link', { name: 'Brand 002' }).click();
  await expect(page).toHaveURL('/brands/brand-002');
  await expect(page.getByRole('heading', { level: 1, name: 'Brand 002' })).toBeVisible();
});

test('/brands lists every brand on phones, tablets and desktops', async ({ page }) => {
  test.setTimeout(120_000);
  for (const count of [0, 1, 12, 100]) {
    await showBrands(count);
    for (const viewport of [
      { width: 360, height: 740 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      const what = `${count} brands at ${viewport.width}px`;
      await page.setViewportSize(viewport);
      await page.goto('/brands');
      const directory = page.getByRole('region', { name: 'Brands' });
      if (count === 0) {
        await expect(directory.getByText('No brands yet.'), what).toBeVisible();
        await expect(directory.getByRole('link', { name: 'Browse all products' }), what).toHaveAttribute('href', '/products');
      } else {
        await expect(directory.getByRole('listitem'), what).toHaveCount(count);
      }
      await expect(page.getByRole('searchbox', { name: 'Find a brand' }), what).toHaveCount(count > 12 ? 1 : 0);
      await expectNoSidewaysScroll(page, `/brands, ${what}`);
    }
  }
  // Past 12, the list can be narrowed by name.
  await page.getByRole('searchbox', { name: 'Find a brand' }).fill('brand 09');
  await expect(page.getByRole('region', { name: 'Brands' }).getByRole('listitem')).toHaveCount(10);
});
