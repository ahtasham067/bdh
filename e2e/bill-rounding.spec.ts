import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCity, fitsWidth, flatRateCard, loginAdmin, resetData } from './support';

// The bill (lib/bill.ts): a % off, bulk and extra discounts apply in full, to the paisa, and only the
// final total is rounded to a whole rupee (nearest, .50 up). The difference is its own line, the
// rounding adjustment, on the cart, the checkout, the confirmation, the admin's order page and the
// manual order page, and the order stores it. Every page shows the same total.
test.describe.configure({ mode: 'serial' });
// Delivery at a flat ₨89 (as before courier delivery): the bills below are built on it.
test.beforeAll(async () => {
  await resetData();
  await flatRateCard(89);
});
test.afterAll(resetData);

const api = async (request: APIRequestContext, id: number) => (await (await request.get(`/api/products/${id}`)).json()) as Record<string, unknown>;

async function setProduct(request: APIRequestContext, id: number, fields: Record<string, string>): Promise<void> {
  const multipart = Object.fromEntries(Object.entries(fields).map(([key, value]) => [`product[${key}]`, value]));
  const saved = await request.put(`/api/products/${id}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` }, multipart });
  expect(saved.ok(), await saved.text()).toBe(true);
}

const summary = (page: Page) => page.getByRole('complementary');

test('less than a rupee off is no longer refused: ₨8 at 5% off is ₨7.60', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/products/1');
  await page.locator('#product-price').fill('8');
  await page.getByRole('group', { name: 'Discount as' }).getByRole('button', { name: '% off' }).click();
  await page.getByLabel('Discount (% off)').fill('5');
  await expect(page.getByText('Customers pay ₨7.60.')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page).toHaveURL(/\/admin\/products(\?|$)/);
  expect(await api(request, 1)).toMatchObject({ price: '7.6', sellingPrice: '8.0', hasDiscount: true });
});

let orderId = '';

test('a customer pays ₨346 for ₨345.50 (3 × ₨85.50 + ₨89): the same bill on every page', async ({ page, request }) => {
  await setProduct(request, 1, { selling_price: '95', discounted_price: '', discount_percent: '10' });
  expect(await api(request, 1)).toMatchObject({ price: '85.5', sellingPrice: '95.0' });

  await page.goto('/products/blue-ball-pen');
  await expect(page.locator('main')).toContainText('₨85.50');
  await page.locator('main').getByRole('button', { name: 'Add to cart' }).first().click();
  await page.goto('/cart');
  const line = page.locator('main li').filter({ hasText: 'Blue Ball Pen' });
  await line.getByRole('button', { name: 'One more Blue Ball Pen' }).click();
  await line.getByRole('button', { name: 'One more Blue Ball Pen' }).click();
  await expect(line).toContainText('₨256.50');

  const bill = async () => {
    await expect(summary(page)).toContainText('₨256.50');
    await expect(summary(page)).toContainText('₨89');
    await expect(summary(page)).toContainText('Rounding adjustment');
    await expect(summary(page)).toContainText('+₨0.50');
    await expect(summary(page)).toContainText('₨346');
  };
  // The cart has no city yet: delivery (and the rounding of the total) is worked out at checkout.
  await expect(summary(page)).toContainText('₨256.50');
  await expect(summary(page)).toContainText('At checkout');
  // A phone, a tablet and a desktop: the bill fits.
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(summary(page)).toContainText('₨256.50');
    expect(await fitsWidth(page), `cart at ${width}px`).toBe(true);
  }

  await page.goto('/checkout');
  await page.getByLabel('Full name *').fill('Rounding Guest');
  await page.getByLabel('Phone number *').fill('0300 5554444');
  await page.getByLabel('Address *').fill('House 5, Street 8, Farid Town, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  await bill();
  await page.setViewportSize({ width: 360, height: 900 });
  expect(await fitsWidth(page), 'checkout at 360px').toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Place order' }).click();

  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  orderId = new URL(page.url()).pathname.split('/').pop()!;
  await bill();

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  const main = page.locator('main');
  await expect(main).toContainText('Rounding adjustment');
  await expect(main).toContainText('+₨0.50');
  await expect(main).toContainText('₨346');
  await expect(main).toContainText('₨256.50');
});

test('the order stores the rounded total and the adjustment; the rider collects ₨346', async ({ page, request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: admin })).json();
  expect(details).toMatchObject({ subtotal: 256.5, deliveryCharges: 89, roundingAdjustment: 0.5, total: 346 });
  expect(details.items[0]).toMatchObject({ quantity: 3, unitPrice: 85.5, lineTotal: 256.5 });
  const listed = await (await request.get('/api/orders', { headers: admin })).json();
  const order = (listed.orders ?? listed).find((entry: { id: string }) => entry.id === orderId);
  expect(order).toMatchObject({ subtotal: '256.5', deliveryCharges: '89.0', roundingAdjustment: 0.5, total: 346 });

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  const href = (await page.locator('main').getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href'))!;
  expect(decodeURIComponent(href)).toContain('Collect: ₨346 (cash on delivery)');
});

test('staff give 12.5% extra off ₨100: ₨87.50 + ₨89 = ₨176.50, billed ₨177', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders/new');
  await page.getByPlaceholder('Search products...').fill('Geometry');
  await page.getByRole('button', { name: 'Add Geometry Box' }).click();
  // The delivery charge (and so the rounded total) needs the customer's city.
  await chooseCity(page, 'Sahiwal');
  const line = summary(page).getByRole('listitem').filter({ hasText: 'Geometry Box' });
  await line.getByLabel('Extra discount on Geometry Box as').selectOption('percent');
  await line.getByLabel('Extra discount (optional)').fill('12.5');
  await expect(line).toContainText('₨87.50 each after the extra discount (₨12.50 off)');
  await expect(summary(page)).toContainText('−₨12.50');
  await expect(summary(page)).toContainText('Rounding adjustment');
  await expect(summary(page)).toContainText('+₨0.50');
  await expect(summary(page)).toContainText('₨177');

  await page.locator('#name').fill('Rounding Phone');
  await page.locator('#phone').fill('03115556666');
  await page.locator('#address').fill('Shop 9, Sadar Bazaar, Sahiwal');
  await page
    .getByRole('button', { name: /Today|Tomorrow/ })
    .first()
    .click();
  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fitsWidth(page), `manual order at ${width}px`).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const created = page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create order' }).click();
  const { orderId: manualId } = await (await created).json();
  await expect(page).toHaveURL(/\/admin\/orders\/\d+$/, { timeout: 15_000 });
  await expect(page.locator('main')).toContainText('+₨0.50');
  await expect(page.locator('main')).toContainText('₨177');

  const details = await (await request.get(`/api/admin/orders/${manualId}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
  expect(details).toMatchObject({ subtotal: 87.5, deliveryCharges: 89, roundingAdjustment: 0.5, total: 177 });
  expect(details.items[0]).toMatchObject({ unitPrice: 87.5, extraDiscount: { type: 'percent', value: 12.5, amount: 12.5 } });
});

test('the quote: whole-rupee carts have no adjustment; a bill rounds down too', async ({ request }) => {
  const quote = async (items: unknown[]) => (await request.post('/api/cart/quote', { data: { items, deliveryType: 'delivery', city: 'Sahiwal' } })).json();
  // Geometry Box is ₨100: nothing to round, and orders keep their old shape.
  expect(await quote([{ id: 3, quantity: 1 }])).toMatchObject({ subtotal: 100, deliveryCharges: 89, roundingAdjustment: 0, total: 189 });
  // ₨85.50 × 1 + ₨89 = ₨174.50: up to ₨175. ₨85.50 × 2 + ₨89 = ₨260: nothing.
  expect(await quote([{ id: 1, quantity: 1 }])).toMatchObject({ subtotal: 85.5, roundingAdjustment: 0.5, total: 175 });
  expect(await quote([{ id: 1, quantity: 2 }])).toMatchObject({ subtotal: 171, roundingAdjustment: 0, total: 260 });
  // ₨7.60 (5% off ₨8) + ₨89 = ₨96.60: up to ₨97.
  await setProduct(request, 1, { selling_price: '8', discounted_price: '', discount_percent: '5' });
  expect(await quote([{ id: 1, quantity: 1 }])).toMatchObject({ subtotal: 7.6, roundingAdjustment: 0.4, total: 97 });
  // 33.33% off ₨7 is ₨4.67; ₨4.67 × 3 + ₨89 = ₨103.01: down to ₨103.
  await setProduct(request, 1, { selling_price: '7', discount_percent: '33.33' });
  expect(await quote([{ id: 1, quantity: 3 }])).toMatchObject({ subtotal: 14.01, roundingAdjustment: -0.01, total: 103 });
});
