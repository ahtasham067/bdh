import { expect, test, type Page } from '@playwright/test';
import { resetData, showBrands } from './support';

// "Shop by brand" on the home page (components/home/brand-tiles.tsx), the categories' twin: two rows
// of 6 tiles from 1024px, 6 below, "View all" to /brands only when brands are left out, and no section
// at all without brands. /brands lists every one (a "Find a brand" field past 12) and says so when
// there are none. The test sets the brands in the database (the server renders them).
test.beforeAll(resetData);
test.afterAll(resetData);

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];

const brandSection = (page: Page) => page.locator('section').filter({ has: page.getByRole('heading', { name: 'Shop by brand' }) });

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

test('0, 1, 12 and 100 brands: the home section and /brands on phones, tablets and desktops', async ({ page }) => {
  test.setTimeout(240_000);
  for (const count of [0, 1, 12, 100]) {
    await showBrands(count);
    for (const viewport of VIEWPORTS) {
      const what = `${count} brands at ${viewport.width}px`;
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Shop by category' }), what).toBeVisible();
      if (count === 0) {
        await expect(page.getByRole('heading', { name: 'Shop by brand' }), what).toHaveCount(0);
      } else {
        const section = brandSection(page);
        const limit = viewport.width >= 1024 ? 12 : 6;
        const tiles = section.getByRole('listitem').getByRole('link').filter({ visible: true });
        await expect(tiles, what).toHaveCount(Math.min(count, limit));
        // The brand with the most products comes first.
        await expect(tiles.first(), what).toHaveAttribute('href', '/brands/brand-001');
        await expect(section.getByRole('link', { name: `View all ${count} brands` }), what).toBeVisible({ visible: count > limit });
      }
      await expectNoOverflow(page, `home, ${what}`);

      await page.goto('/brands');
      const directory = page.getByRole('region', { name: 'Brands' });
      if (count === 0) {
        await expect(directory.getByText('No brands yet.'), what).toBeVisible();
        await expect(directory.getByRole('link', { name: 'Browse all products' }), what).toHaveAttribute('href', '/products');
      } else {
        await expect(directory.getByRole('listitem'), what).toHaveCount(count);
      }
      await expect(page.getByRole('searchbox', { name: 'Find a brand' }), what).toHaveCount(count > 12 ? 1 : 0);
      await expectNoOverflow(page, `/brands, ${what}`);
    }
  }
  // Past 12, the list can be narrowed by name; "View all" opens it.
  await page.getByRole('searchbox', { name: 'Find a brand' }).fill('brand 09');
  await expect(page.getByRole('region', { name: 'Brands' }).getByRole('listitem')).toHaveCount(10);
  await page.goto('/');
  await brandSection(page).getByRole('link', { name: 'View all 100 brands' }).click();
  await expect(page).toHaveURL('/brands');
});
