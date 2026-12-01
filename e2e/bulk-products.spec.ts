import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCategory, chooseCity, fitsWidth, loginAdmin, resetData } from './support';

// Bulk products made from scratch in the admin's product form, with a picture (a save with a picture
// used to fail as a server error where Cloudinary wasn't set up; lib/server/backend/images.ts now
// answers with a message instead), then bought from the minimum up: 6, 7, 8, 9 notebooks, fewer
// refused, and the order keeps the bulk price per piece.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const IMAGE = {
  name: 'bulk.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
};

async function startProduct(page: Page, name: string, stock: string) {
  await page.goto('/admin/products/new');
  await page.locator('#name').fill(name);
  await chooseCategory(page, 'Stationery');
  await page.locator('#product-images').setInputFiles(IMAGE);
  await page.locator('#stock').fill(stock);
}

async function sellInBulk(page: Page, minimum: string, price: string) {
  await page.getByRole('checkbox', { name: 'Pack/Bulk' }).check();
  await page.getByRole('radiogroup', { name: 'Pack or bulk' }).getByRole('radio', { name: /^Bulk/ }).check();
  await page.getByLabel('Minimum quantity (pieces)').fill(minimum);
  await page.getByLabel('Bulk price per piece (₨)').fill(price);
}

async function listed(request: APIRequestContext, name: string) {
  const { products } = await (await request.get(`/api/products?search=${encodeURIComponent(name)}`)).json();
  return (products as Record<string, unknown>[]).find((product) => product.name === name)!;
}

test('the admin creates a pencil box (single, or bulk from 12) and a notebook (bulk only, from 6), with pictures', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);

  await startProduct(page, 'Bulk Pencil Box', '200');
  await page.locator('#product-price').fill('250');
  await sellInBulk(page, '12', '200');
  await page.getByLabel('Bulk discount (₨)').fill('180');
  await expect(page.getByText('Customers order 12 pieces or more, at ₨180 each (₨2,160 for 12).')).toBeVisible();
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products(\?|$)/);

  await startProduct(page, 'Bulk Notebook', '100');
  await page.getByRole('checkbox', { name: 'Sell single pieces' }).uncheck();
  await sellInBulk(page, '6', '120');
  await page.getByRole('group', { name: 'Bulk discount as' }).getByRole('button', { name: '% off' }).click();
  await page.getByLabel('Bulk discount (% off)').fill('10');
  await expect(page.getByText('Customers order 6 pieces or more, at ₨108 each (₨648 for 6).')).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);
  await page.getByRole('button', { name: 'Create product' }).click();
  await expect(page).toHaveURL(/\/admin\/products(\?|$)/);

  expect(await listed(request, 'Bulk Pencil Box')).toMatchObject({
    sellSingle: true,
    sellPack: true,
    packMode: 'bulk',
    packSize: 12,
    image: expect.stringContaining('res.cloudinary.com'),
  });
  expect(await listed(request, 'Bulk Notebook')).toMatchObject({
    sellSingle: false,
    sellPack: true,
    packMode: 'bulk',
    packSize: 6,
    image: expect.stringContaining('res.cloudinary.com'),
  });
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const notebook = await (await request.get(`/api/products/${(await listed(request, 'Bulk Notebook')).id}`, { headers: admin })).json();
  expect(notebook).toMatchObject({ packDiscountPercent: 10 });
});

test('customers buy 6, 7, 8 or 9 notebooks, fewer is refused, and the order keeps 9 × ₨108', async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/products/bulk-notebook');
  const main = page.locator('main');
  await expect(main).toContainText('Bulk price per piece, for 6 pieces or more');
  await expect(main).toContainText('6 pieces · ₨648');
  await expect(main.getByRole('button', { name: 'One less' })).toBeDisabled();
  expect(await fitsWidth(page)).toBe(true);
  await main.getByRole('button', { name: 'Add to cart' }).click();

  await page.goto('/cart');
  const line = page.getByRole('listitem').filter({ hasText: 'Bulk Notebook' });
  const quantity = line.getByRole('spinbutton', { name: /Quantity of Bulk Notebook/ });
  const summary = page.getByRole('complementary');
  await expect(quantity).toHaveValue('6');
  await expect(summary).toContainText('₨648');
  for (const [count, total] of [
    [7, '₨756'],
    [8, '₨864'],
    [9, '₨972'],
  ] as const) {
    await line.getByRole('button', { name: /One more Bulk Notebook/ }).click();
    await expect(quantity).toHaveValue(String(count));
    await expect(summary).toContainText(total);
  }
  await quantity.fill('4');
  await quantity.blur();
  await expect(line).toContainText('Bulk orders start at 6 pieces.');
  await expect(quantity).toHaveValue('6');
  await quantity.fill('9');
  await quantity.blur();
  await expect(summary).toContainText('₨972');
  expect(await fitsWidth(page)).toBe(true);

  const { id } = await listed(request, 'Bulk Notebook');
  const short = await request.post('/api/cart/quote', { data: { items: [{ id, product_id: id, purchase: 'bulk', quantity: 5 }] } });
  expect(JSON.stringify(await short.json())).toContain('Bulk orders of “Bulk Notebook” start at 6 pieces.');

  await page.goto('/checkout');
  await page.getByLabel('Full name *').fill('Bulk Buyer');
  await page.getByLabel('Phone number *').fill('0300 1112223');
  await page.getByLabel('Address *').fill('House 9, Street 3, Farid Town, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  const orderId = new URL(page.url()).pathname.split('/').pop();
  const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
  expect(details.items[0]).toMatchObject({ name: 'Bulk Notebook (Bulk)', purchase: 'bulk', quantity: 9, pieces: 9, unitPrice: 108, originalPrice: 120 });
  expect(details.subtotal).toBe(972);
});
