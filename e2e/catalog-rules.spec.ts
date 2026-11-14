import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, chooseCategory, adminToken, loginAdmin, resetData } from './support';

// Stock is optional for a product that doesn't track it (it can still be bought at 0), and stays
// required, and limiting, for one that does. The cost per piece takes up to 2 decimal places, and
// reopens as typed.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const auth = async (request: APIRequestContext) => ({ Authorization: `Bearer ${await adminToken(request)}` });
const quote = async (request: APIRequestContext, items: Record<string, unknown>[]) => (await request.post('/api/cart/quote', { data: { items } })).json();

test('the form saves a product that does not track stock without a stock, with a cost of 4.66; it can be bought', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/new');
  await page.locator('#name').fill('E2E Untracked Clips');
  await chooseCategory(page, 'Stationery');
  await page.locator('#cost').fill('4.66');
  await page.locator('#product-price').fill('15');

  // Tracked, the stock is needed.
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('Enter the stock (0 or more pieces).');

  // Not tracked, it may stay empty.
  await page.getByRole('checkbox', { name: 'Track stock (stop selling at 0)' }).uncheck();
  await expect(page.locator('#stock')).toHaveAttribute('placeholder', 'Optional');
  await expect(page.locator('main')).toContainText('Optional: not tracked, so orders are never limited.');
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL('/admin/products');

  const headers = await auth(page.request);
  const [clips] = (await (await page.request.get('/api/products?search=E2E%20Untracked%20Clips', { headers })).json()).products;
  expect(clips).toMatchObject({ stock: 0, trackStockQuantity: false, inStock: true, purchasingPrice: '4.66' });

  // Customers can buy it, at 0 in stock.
  const quoted = await quote(page.request, [{ id: clips.id, quantity: 3 }]);
  expect(quoted).toMatchObject({ ok: true, subtotal: 45 });

  // Reopened, the cost reads as typed; 12.50 saves as 12.50, and a third decimal is refused.
  await page.goto(`/admin/products/${clips.id}`);
  await expect(page.locator('#cost')).toHaveValue('4.66');
  await expect(page.locator('#stock')).toHaveValue('0');
  await page.locator('#cost').fill('12.50');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL('/admin/products');
  await page.goto(`/admin/products/${clips.id}`);
  await expect(page.locator('#cost')).toHaveValue('12.50');
  await page.locator('#cost').fill('4.666');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('main').getByRole('alert')).toHaveText('The cost per piece can have at most 2 decimal places (like 4.66).');
  expect((await (await page.request.get(`/api/products/${clips.id}`, { headers })).json()).purchasingPrice).toBe('12.5');
});

test('the API: stock optional only when not tracked, sizes too; costs of 99.99 kept, a third decimal refused', async ({ request }) => {
  const headers = await auth(request);
  const category = (await (await request.get('/api/categories')).json()).find((entry: { name: string }) => entry.name === 'Stationery').id;
  const create = (fields: Record<string, string>) =>
    request.post('/api/products', {
      headers,
      multipart: { 'product[category_id]': String(category), 'product[selling_price]': '20', 'product[purchasing_price]': '10', ...fields },
    });

  const tracked = await create({ 'product[name]': 'E2E Tracked Blank', 'product[track_stock_quantity]': 'true', 'product[stock]': '' });
  expect(tracked.status()).toBe(422);
  // The Rails model's messages, as before.
  expect((await tracked.json()).errors).toEqual(["Stock can't be blank", 'Stock is not a number']);

  const untracked = await create({ 'product[name]': 'E2E Untracked Blank', 'product[track_stock_quantity]': 'false', 'product[stock]': '', 'product[purchasing_price]': '99.99' });
  expect(untracked.status()).toBe(201);
  expect(await untracked.json()).toMatchObject({ stock: 0, trackStockQuantity: false, purchasingPrice: '99.99', inStock: true });

  // An edit leaving the stock empty keeps the count.
  const id = (await untracked.json()).id;
  expect((await request.put(`/api/products/${id}`, { headers, multipart: { 'product[stock]': '7' } })).status()).toBe(200);
  const kept = await request.put(`/api/products/${id}`, { headers, multipart: { 'product[stock]': '', 'product[purchasing_price]': '12.50' } });
  expect(await kept.json()).toMatchObject({ stock: 7, purchasingPrice: '12.5' });

  const tooPrecise = await create({ 'product[name]': 'E2E Precise', 'product[stock]': '1', 'product[purchasing_price]': '4.666' });
  expect(tooPrecise.status()).toBe(422);
  expect((await tooPrecise.json()).errors).toEqual(['Purchasing price must have at most 2 decimal places']);

  // Sizes of a product that doesn't track stock: empty stock is 0, and each size can be bought.
  const sizes = JSON.stringify([
    { size_name: 'Small', stock: '', purchasing_price: '4.66', sell_single: true, selling_price: '20', sell_pack: false },
    { size_name: 'Large', stock: '', sell_single: true, selling_price: '30', sell_pack: false },
  ]);
  const sized = await create({ 'product[name]': 'E2E Untracked Sizes', 'product[track_stock_quantity]': 'false', 'product[stock]': '', 'product[sizes]': sizes });
  expect(sized.status()).toBe(201);
  const sizedJson = await (await request.get(`/api/products/${(await sized.json()).id}?include_sizes=all`, { headers })).json();
  expect(sizedJson.sizes.map((size: { stock: number; inStock: boolean; purchasingPrice: string | null }) => [size.stock, size.inStock, size.purchasingPrice])).toEqual([
    [0, true, '4.66'],
    [0, true, null],
  ]);
  const line = await quote(request, [{ id: sizedJson.id, sizeId: sizedJson.sizes[0].id, quantity: 5 }]);
  expect(line.ok).toBe(true);
  // A tracked size still needs its stock.
  const trackedSizes = await create({ 'product[name]': 'E2E Tracked Sizes', 'product[track_stock_quantity]': 'true', 'product[stock]': '0', 'product[sizes]': sizes });
  expect(trackedSizes.status()).toBe(422);
  expect((await trackedSizes.json()).errors).toContain('Size "Small": enter the stock (0 or more pieces).');
});

test('a product that tracks stock is still limited by it', async ({ request }) => {
  // The Stapler tracks stock and has none; the Eraser doesn't track it (both at 0).
  const stapler = await quote(request, [{ id: 8, quantity: 1 }]);
  expect(stapler.ok).toBe(false);
  expect(stapler.lines[0].problems[0]).toContain('is currently out of stock');
  expect(await quote(request, [{ id: 7, quantity: 40 }])).toMatchObject({ ok: true });
});
