import { expect, test } from '@playwright/test';
import { adminToken, resetData } from './support';

// Product descriptions: bullet lines show as a list on the product page (each point on its own
// line), paragraphs keep their line breaks, and markup stays text. Cards show one line without
// bullet signs.
test.beforeAll(resetData);

test('bullet points show as list items; paragraphs and markup stay as typed', async ({ page }) => {
  const description = 'A sturdy geometry box.\nFor school and office.\n\n• Blue ink\n• Smooth writing\n- Suitable for school use\n• <b>Available</b> in multiple sizes';
  const saved = await page.request.put('/api/products/3', {
    headers: { Authorization: `Bearer ${await adminToken(page.request)}` },
    multipart: { 'product[description]': description },
  });
  expect(saved.ok()).toBe(true);

  await page.goto('/products/geometry-box');
  const about = page.locator('main').locator('div', { has: page.getByRole('heading', { name: 'About this product' }) }).last();
  await expect(about.locator('li')).toHaveText(['Blue ink', 'Smooth writing', 'Suitable for school use', '<b>Available</b> in multiple sizes']);
  await expect(about.locator('b')).toHaveCount(0);
  const paragraph = about.locator('p').first();
  await expect(paragraph).toHaveText('A sturdy geometry box.For school and office.');
  await expect(paragraph.locator('br')).toHaveCount(1);
  // Each point on its own line.
  const tops = await about.locator('li').evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(4);

  // A card: one line, no bullet signs.
  await page.goto('/products?search=Geometry');
  await expect(page.getByText('A sturdy geometry box. For school and office. · Blue ink · Smooth writing', { exact: false }).first()).toBeAttached();
});
