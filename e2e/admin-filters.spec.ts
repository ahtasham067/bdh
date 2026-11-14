import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, loginAdmin, resetData } from './support';

// Inventory AD4 and AD14: the products page's filters and sort, and the orders date filter, on the seed data.
test.beforeAll(resetData);

/** The products table's rows as [name, category, stock]; the name is its link's (beside it, the thumbnail's "No image"). */
async function productRows(page: Page): Promise<string[][]> {
  const table = page.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Stock' }) });
  return table.locator('tbody tr').evaluateAll((rows) =>
    rows.map((row) =>
      Array.from(row.querySelectorAll('td'))
        .slice(0, 4)
        .map((cell, index) => ((index === 0 ? cell.querySelector('a') : cell) as HTMLElement).innerText.replace(/\s+/g, ' ').trim()),
    ),
  ).then((rows) => rows.map(([name, category, , stock]) => [name, category, stock]));
}

async function expectProducts(page: Page, names: string[]): Promise<string[][]> {
  await expect.poll(async () => (await productRows(page)).map(([name]) => name).sort()).toEqual([...names].sort());
  return productRows(page);
}

test('products: search by name, low stock (per size), category filter and sort', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products');

  await page.locator('#product-search').fill('pen');
  await expectProducts(page, ['Blue Ball Pen', 'Café Crème Pencil', 'Price Match Pen', 'Pen 100% Recycled']);
  await page.getByRole('button', { name: 'Clear filters' }).click();

  // Low stock counts each size, and only products that track stock (Eraser doesn't).
  await page.locator('#stock-filter').selectOption('low');
  const lowStock = await expectProducts(page, ['Red Notebook', 'Marker Set', 'Sketch Pad', 'Stapler', 'Café Crème Pencil', 'Shadowed Product', 'Shadowing Product']);
  expect(Object.fromEntries(lowStock.map(([name, , stock]) => [name, stock]))).toMatchObject({
    'Red Notebook': '5 pieces',
    'Marker Set': '10 pieces in 2 sizes · some low',
    'Sketch Pad': '3 pieces in 2 sizes · some low',
    Stapler: '0 pieces',
  });

  await page.locator('#stock-filter').selectOption('all');
  await page.locator('#category-filter').selectOption({ label: 'General Store' });
  const general = await expectProducts(page, ['Glue Stick', 'Sketch Pad', 'Eraser', 'Stapler']);
  for (const [name, category] of general) expect(category, name).toBe('General Store');

  await page.locator('#sort').selectOption('price-desc');
  await expect.poll(async () => (await productRows(page)).map(([name]) => name)).toEqual(['Stapler', 'Sketch Pad', 'Glue Stick', 'Eraser']);
  await page.locator('#sort').selectOption('name-asc');
  await expect.poll(async () => (await productRows(page)).map(([name]) => name)).toEqual(['Eraser', 'Glue Stick', 'Sketch Pad', 'Stapler']);
});

test('orders: the date filter keeps the orders placed between the two days (UTC)', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  // The first cell is the order number over the customer (inner text keeps the line break between them).
  const orderIds = async () =>
    (await page.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Order' }) }).locator('tbody tr td:first-child').allInnerTexts()).map(
      (cell) => /^#(\d+)/.exec(cell)?.[1] ?? cell,
    );

  await page.locator('#start-date').fill('2026-02-01');
  await page.locator('#end-date').fill('2026-02-28');
  // Newest first; 14 was placed at 00:15 UTC on 16 February.
  await expect.poll(orderIds).toEqual(['9', '8', '14', '13', '7', '6', '5', '4']);

  await page.locator('#start-date').fill('2026-03-03');
  await page.locator('#end-date').fill('2026-03-03');
  await expect.poll(orderIds).toEqual(['16']);
});
