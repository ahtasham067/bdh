import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, adminToken, fitsWidth, loginAdmin, ordering, resetData } from './support';

// Pack/Bulk: in the product form "Pack/Bulk" sells either a fixed pack or bulk pieces. Bulk is a price
// per piece from a minimum quantity, with no maximum but the stock: customers choose 12, 13, 14…
// pieces; fewer than the minimum is refused by the page and by the server, and the order takes the
// pieces from stock.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const ERASER = 7;

async function product(request: APIRequestContext) {
  return (await (await request.get(`/api/products/${ERASER}`)).json()) as Record<string, unknown>;
}

test('the admin sells Eraser in bulk: 12 or more at 15 each', async ({ page, request }) => {
  const headers = { Authorization: `Bearer ${await adminToken(request)}` };
  // Tracked stock of 40 pieces, to see the order take them.
  const stocked = await request.put(`/api/products/${ERASER}`, { headers, multipart: { 'product[track_stock_quantity]': 'true', 'product[stock]': '40' } });
  expect(stocked.ok(), await stocked.text()).toBe(true);

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/products/${ERASER}`);
  await page.getByRole('checkbox', { name: 'Pack/Bulk' }).check();
  await page.getByRole('radiogroup', { name: 'Pack or bulk' }).getByRole('radio', { name: /^Bulk/ }).check();
  await page.getByLabel('Minimum quantity (pieces)').fill('12');
  await page.getByLabel('Bulk price per piece (₨)').fill('15');
  await expect(page.getByText('Customers order 12 pieces or more, at ₨15 each (₨180 for 12).')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/admin\/products(\?|$)/);
  expect(await product(request)).toMatchObject({ sellPack: true, packMode: 'bulk', packSize: 12, packPrice: '15.0' });
});

test('customers choose bulk from 12 pieces up; the cart keeps a bulk line at 12 or more', async ({ page }) => {
  await page.goto('/products/eraser');
  const main = page.locator('main');
  await main
    .getByRole('group', { name: 'Buy as' })
    .getByRole('button', { name: /^Bulk \(12\+\)/ })
    .click();
  await expect(main).toContainText('Bulk price per piece, for 12 pieces or more');
  await expect(main.getByRole('button', { name: 'One less' })).toBeDisabled();
  await expect(main).toContainText('12 pieces · ₨180');
  await main.getByRole('button', { name: 'One more' }).click();
  await expect(main).toContainText('13 pieces · ₨195');
  await main.getByRole('button', { name: 'Add to cart' }).click();

  await page.goto('/cart');
  const line = page.getByRole('listitem').filter({ hasText: 'Eraser' });
  await expect(line).toContainText('Bulk');
  await expect(line).toContainText('each, bulk (12 or more)');
  await expect(line.getByRole('spinbutton', { name: /Quantity of Eraser/ })).toHaveValue('13');
  await line.getByRole('button', { name: /One less Eraser/ }).click();
  await expect(line.getByRole('spinbutton', { name: /Quantity of Eraser/ })).toHaveValue('12');
  await expect(line.getByRole('button', { name: /One less Eraser/ })).toBeDisabled();
  await expect(page.getByRole('complementary')).toContainText('₨180');
  expect(await fitsWidth(page)).toBe(true);
});

test('the server refuses fewer than 12, takes 12 or more from stock, and the admin sees Bulk', async ({ request }) => {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  const headers = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  const { options } = await ordering(request);
  const order = (quantity: number) => ({
    items: [{ id: ERASER, product_id: ERASER, purchase: 'bulk', quantity, price: 15 }],
    shippingAddress: { name: 'Ali Customer', email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: 'House 1, Street 2, Sahiwal', city: 'Sahiwal' },
    paymentMethod: 'cod',
    deliverySlot: options[0].id,
  });

  const short = await request.post('/api/orders', { headers, data: order(11) });
  expect(short.status()).toBe(422);
  expect(JSON.stringify(await short.json())).toContain('Bulk orders of “Eraser” start at 12 pieces.');

  const placed = await request.post('/api/orders', { headers, data: order(14) });
  expect(placed.status(), await placed.text()).toBe(201);
  const { orderId } = await placed.json();
  expect((await product(request)).stock).toBe(26);

  const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
  expect(details.items[0]).toMatchObject({ name: 'Eraser (Bulk)', baseName: 'Eraser', purchase: 'bulk', quantity: 14, pieces: 14, unitPrice: 15 });
});
