import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCity, fitsWidth, flatRateCard, loginAdmin, putSettings, resetData } from './support';

// The minimum order amount (lib/minimum-order.ts): the admin sets it in Settings; online orders need
// that much in items (discounted prices, before delivery). The cart and checkout show it and hold the
// order until it's met, the server refuses orders below it whatever the browser sends, and staff's
// phone orders may go below it. Seed prices: Geometry Box ₨100 (was ₨150), Blue Ball Pen ₨50; delivery
// is a fixed ₨89.
test.describe.configure({ mode: 'serial' });
// Delivery at a flat ₨89 (as before courier delivery): the bills below are built on it.
test.beforeAll(async () => {
  await resetData();
  await flatRateCard(89);
});
test.afterAll(async ({ request }) => putSettings(request, { minimumOrderAmount: 0 }));

const ORDER = {
  shippingAddress: { name: 'Api Guest', phone: '0311 2223333', address: 'House 1, Street 2, Model Town', city: 'Sahiwal' },
  paymentMethod: 'cod',
  deliverySlot: 'tomorrow-3:00-PM',
};
const message = (minimum: string, missing: string) => `The minimum order is ${minimum} (items, before delivery). Add ${missing} more to place your order.`;

function guestOrder(request: APIRequestContext, items: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  return request.post('/api/orders', { data: { guest: true, items, ...ORDER, ...extra } });
}

async function customerToken(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  return ((await login.json()) as { token: string }).token;
}

async function addToCart(page: Page, slug: string): Promise<void> {
  await page.goto(`/products/${slug}`);
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
}

const summary = (page: Page) => page.locator('aside');
const proceed = (page: Page) => summary(page).getByRole('button', { name: 'Proceed to checkout' });
const proceedLink = (page: Page) => summary(page).getByRole('link', { name: 'Proceed to checkout' });

test('the admin sets the minimum order; bad amounts and other roles are refused', async ({ page, request }) => {
  // Anonymous, customers and stock managers can't change it.
  expect((await request.put('/api/settings', { data: { minimumOrderAmount: 500 } })).status()).toBe(401);
  const customer = await customerToken(request);
  expect((await request.put('/api/settings', { headers: { Authorization: `Bearer ${customer}` }, data: { minimumOrderAmount: 500 } })).status()).toBe(401);
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const stockManager = ((await login.json()) as { token: string }).token;
  expect((await request.put('/api/settings', { headers: { Authorization: `Bearer ${stockManager}` }, data: { minimumOrderAmount: 500 } })).status()).toBe(403);

  // Whole rupees, 0 or more.
  const token = await adminToken(request);
  for (const bad of [-1, 1.5, 'abc', '']) {
    const refused = await request.put('/api/settings', { headers: { Authorization: `Bearer ${token}` }, data: { minimumOrderAmount: bad } });
    expect(refused.status(), String(bad)).toBe(422);
    expect((await refused.json()).errors).toEqual(['Enter the minimum order amount as a whole number of rupees, 0 or more (0 means no minimum).']);
  }
  expect((await (await request.get('/api/settings')).json()).minimumOrderAmount).toBe(0);

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/settings');
  await expect(page.getByText('No minimum order: any amount can be ordered online.')).toBeVisible();
  const field = page.getByLabel('Minimum order amount (₨)');
  await expect(field).toHaveValue('0');
  await field.fill('-50');
  await page.getByRole('button', { name: 'Save minimum order' }).click();
  const main = page.locator('main');
  await expect(main.getByRole('alert')).toContainText('Enter the minimum order amount as a whole number of rupees');

  await field.fill('250');
  await page.getByRole('button', { name: 'Save minimum order' }).click();
  await expect(main.getByRole('status').filter({ hasText: 'Saved.' })).toContainText('Online orders now need at least ₨250 in items.');
  await page.reload();
  await expect(page.getByLabel('Minimum order amount (₨)')).toHaveValue('250');
  await expect(page.getByText('Current minimum order: ₨250')).toBeVisible();
  // Saving it left the delivery settings as they were.
  expect(await (await request.get('/api/settings')).json()).toMatchObject({ minimumOrderAmount: 250, freeDeliveryThreshold: 4000 });
});

test('the cart shows the minimum and holds checkout until the items reach it', async ({ page }) => {
  await addToCart(page, 'geometry-box');
  await page.goto('/cart');
  const notice = summary(page).getByRole('status').filter({ hasText: 'Minimum order ₨250' });
  // ₨100 after its discount (₨150 before): ₨150 to go.
  await expect(notice).toContainText('Add ₨150 more to reach the minimum order of ₨250.');
  await expect(proceed(page)).toBeDisabled();
  await expect(summary(page)).toContainText('Minimum order: ₨250 in items, before delivery');

  // Two: ₨200 in items (delivery worked out at checkout), still short: delivery doesn't count.
  await page.getByRole('button', { name: 'One more Geometry Box' }).click();
  await expect(notice).toContainText('Add ₨50 more');
  await expect(summary(page)).toContainText('At checkout');
  await expect(proceed(page)).toBeDisabled();

  // Exactly the minimum (₨200 + ₨50) is enough.
  await addToCart(page, 'blue-ball-pen');
  await page.goto('/cart');
  await expect(proceedLink(page)).toBeVisible();
  await expect(notice).toHaveCount(0);

  // Removing an item brings the minimum back; more items than needed are fine.
  await page.getByRole('button', { name: 'Remove Blue Ball Pen' }).click();
  await expect(proceed(page)).toBeDisabled();
  await page.getByRole('button', { name: 'One more Geometry Box' }).click();
  await expect(proceedLink(page)).toBeVisible();
  await proceedLink(page).click();
  await expect(page).toHaveURL('/checkout');
  await expect(summary(page)).toContainText('Minimum order: ₨250 in items, before delivery');
  await expect(page.getByRole('button', { name: 'Place order' })).toBeEnabled();
  await expect(page.locator('form').getByRole('status').filter({ hasText: 'Minimum order' })).toHaveCount(0);
});

test('checkout holds a guest order below the minimum, and the server refuses one sent directly', async ({ page, request }) => {
  await addToCart(page, 'geometry-box');
  await page.goto('/checkout');
  const notice = page.locator('form').getByRole('status').filter({ hasText: 'Minimum order ₨250' });
  await expect(notice).toContainText('Add ₨150 more to reach the minimum order of ₨250.');
  await page.getByLabel('Full name *').fill('Guest Shopper');
  await page.getByLabel('Phone number *').fill('0300 111 2222');
  await page.getByLabel('Address *').fill('House 4, Street 9, Farid Town near the park');
  await chooseCity(page, 'Sahiwal');
  await expect(page.getByRole('button', { name: 'Place order' })).toBeDisabled();
  await notice.getByRole('link', { name: 'Back to your cart' }).click();
  await expect(page).toHaveURL('/cart');

  // Straight to the API: refused with the same message, whatever subtotal or total the request claims.
  const refused = await guestOrder(request, [{ id: 3, quantity: 1 }], { subtotal: 1000, total: 1089 });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).errors).toEqual([message('₨250', '₨150')]);
  // Delivery doesn't count either: ₨200 in items is still ₨50 short.
  expect((await (await guestOrder(request, [{ id: 3, quantity: 2 }])).json()).errors).toEqual([message('₨250', '₨50')]);
  // At the minimum it is placed.
  const placed = await guestOrder(request, [
    { id: 3, quantity: 2 },
    { id: 1, quantity: 1 },
  ]);
  expect(placed.status()).toBe(201);
});

test('a customer is held to the minimum too; staff phone orders may go below it', async ({ page, request }) => {
  const customer = await customerToken(request);
  const order = (items: Record<string, unknown>[]) =>
    request.post('/api/orders', {
      headers: { Authorization: `Bearer ${customer}` },
      data: { items, ...ORDER, shippingAddress: { ...ORDER.shippingAddress, email: ACCOUNTS.ali.email } },
    });
  const refused = await order([{ id: 1, quantity: 4 }]);
  expect(refused.status()).toBe(422);
  expect((await refused.json()).errors).toEqual([message('₨250', '₨50')]);
  expect((await order([{ id: 1, quantity: 5 }])).status()).toBe(201);

  const token = await adminToken(request);
  const phoneOrder = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${token}` },
    data: { adminCreated: true, items: [{ id: 1, quantity: 1 }], ...ORDER, shippingAddress: { ...ORDER.shippingAddress, email: ACCOUNTS.ali.email } },
  });
  expect(phoneOrder.status()).toBe(201);

  // The manual order page says so, and doesn't stop the order.
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders/new');
  await page.getByPlaceholder('Search products...').fill('Blue Ball Pen');
  await page.getByRole('button', { name: 'Add Blue Ball Pen', exact: true }).click();
  await expect(page.getByText('Below the online minimum order of ₨250. Phone orders can still be placed.')).toBeVisible();
});

test('packs count at their pack price, together with single pieces', async ({ request }) => {
  const token = await adminToken(request);
  const pack = await request.put('/api/products/3', {
    headers: { Authorization: `Bearer ${token}` },
    multipart: { 'product[sell_pack]': 'true', 'product[pack_size]': '10', 'product[pack_price]': '900' },
  });
  expect(pack.ok()).toBe(true);
  await putSettings(request, { minimumOrderAmount: 1000 });

  const quote = await (await request.post('/api/cart/quote', { data: { items: [{ id: 3, quantity: 1, purchase: 'pack' }] } })).json();
  expect(quote).toMatchObject({ subtotal: 900, minimumOrderAmount: 1000 });
  expect((await (await guestOrder(request, [{ id: 3, quantity: 1, purchase: 'pack' }])).json()).errors).toEqual([message('₨1,000', '₨100')]);
  // A pack (₨900) and a piece (₨100) make exactly ₨1,000.
  expect(
    (
      await guestOrder(request, [
        { id: 3, quantity: 1, purchase: 'pack' },
        { id: 3, quantity: 1 },
      ])
    ).status(),
  ).toBe(201);
});

test('on a phone: the settings, cart and checkout fit the screen with the minimum shown', async ({ page, request }) => {
  await putSettings(request, { minimumOrderAmount: 250 });
  await page.setViewportSize({ width: 390, height: 844 });
  await addToCart(page, 'blue-ball-pen');
  await page.goto('/cart');
  await expect(summary(page).getByRole('status').filter({ hasText: 'Minimum order ₨250' })).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);
  await page.goto('/checkout');
  await expect(page.locator('form').getByRole('status').filter({ hasText: 'Minimum order ₨250' })).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/settings');
  await expect(page.getByLabel('Minimum order amount (₨)')).toHaveValue('250');
  expect(await fitsWidth(page)).toBe(true);
});
