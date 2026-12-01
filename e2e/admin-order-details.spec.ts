import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, flatRateCard, loginAdmin, resetData } from './support';

// The admin's order page (/admin/orders/:id): everything an order recorded, from its own rows, so
// later product edits don't change it; admins only, enforced by the API.
test.describe.configure({ mode: 'serial' });
// Delivery at a flat ₨89 (as before courier delivery): the bills below are built on it.
test.beforeAll(async () => {
  await resetData();
  await flatRateCard(89);
});

async function token(request: APIRequestContext, kind: 'admin' | 'stockManager' | 'superAdmin' | 'customer'): Promise<string> {
  const response =
    kind === 'customer'
      ? await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } })
      : await request.post('/api/admin/login', { data: { username: ACCOUNTS[kind].username, password: ACCOUNTS[kind].password } });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { token: string }).token;
}

const items = (page: Page) =>
  page
    .getByRole('region', { name: 'Ordered items' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('list', { name: 'What was chosen' }) });
const noHorizontalScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

let placedId = '';

test('an order with a size, a pack, a color and discounts shows exactly what was bought', async ({ page, request }) => {
  // Geometry Box (3): colors Red and Blue, and a pack of 10 at ₨850 (₨900 before the discount).
  const admin = await token(request, 'admin');
  const configured = await request.put('/api/products/3', {
    headers: { Authorization: `Bearer ${admin}` },
    multipart: {
      'product[colors]': JSON.stringify([
        { name: 'Red', hex: '#D32F2F' },
        { name: 'Blue', hex: '#1565C0' },
      ]),
      'product[sell_pack]': 'true',
      'product[pack_size]': '10',
      'product[pack_price]': '900',
      'product[pack_discounted_price]': '850',
    },
  });
  expect(configured.ok()).toBe(true);

  const customer = await token(request, 'customer');
  const placed = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${customer}` },
    data: {
      items: [
        { id: 3, purchase: 'pack', quantity: 1, color: 'Blue' },
        { id: 3, purchase: 'single', quantity: 2, color: 'Red' },
        // Marker Set (5), size Small (1): SKU MS-S, ₨200, no discount.
        { id: 5, sizeId: 1, purchase: 'single', quantity: 1 },
      ],
      shippingAddress: {
        name: 'Ali Details',
        email: ACCOUNTS.ali.email,
        phone: ACCOUNTS.ali.phone,
        address: '12 Detail Road',
        city: 'Sahiwal',
        zipCode: '57000',
      },
      paymentMethod: 'cod',
      deliverySlot: 'tomorrow-3:00-PM',
    },
  });
  expect(placed.status()).toBe(201);
  placedId = (await placed.json()).orderId;

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${placedId}`);
  await expect(page.getByRole('heading', { name: `Order #${placedId}` })).toBeVisible();
  const main = page.locator('main');
  await expect(main).toContainText(/Placed \d{1,2} \w{3,4} \d{4}, \d{1,2}:\d{2} (am|pm)/);

  const lines = items(page);
  await expect(lines).toHaveCount(3);
  const pack = lines.nth(0);
  await expect(pack).toContainText('Geometry Box');
  await expect(pack.getByRole('list', { name: 'What was chosen' })).toHaveText(/Color: Blue\s*Pack of 10/);
  await expect(pack).toContainText('1 × ₨850 per pack');
  await expect(pack.locator('s')).toHaveText('₨900');
  await expect(pack).toContainText('(10 pieces)');
  await expect(pack).toContainText('₨850');

  const singles = lines.nth(1);
  await expect(singles.getByRole('list', { name: 'What was chosen' })).toHaveText(/Color: Red\s*Single piece/);
  await expect(singles).toContainText('2 × ₨100 per piece');
  await expect(singles.locator('s')).toHaveText('₨150');
  await expect(singles).toContainText('₨200');

  const marker = lines.nth(2);
  await expect(marker).toContainText('Marker Set');
  await expect(marker.getByRole('list', { name: 'What was chosen' })).toHaveText(/Size: Small\s*Single piece\s*SKU: MS-S/);
  await expect(marker).toContainText('1 × ₨200 per piece');
  await expect(marker.locator('s')).toHaveCount(0);
  await expect(marker.getByRole('link', { name: 'View product' })).toHaveAttribute('href', '/admin/products/5');

  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toContainText('Subtotal₨1,250');
  await expect(summary).toContainText('Discount− ₨150');
  await expect(summary).toContainText('Delivery₨89');
  await expect(summary).toContainText('Total₨1,339');
  await expect(summary).toContainText('Cash on delivery');
  await expect(summary).toContainText('Next day, 3:00 - 4:00 PM');

  const customerCard = page.getByRole('region', { name: 'Customer' });
  await expect(customerCard).toContainText('Ali Customer');
  await expect(customerCard.getByRole('link', { name: ACCOUNTS.ali.email })).toHaveAttribute('href', `mailto:${ACCOUNTS.ali.email}`);
  await expect(customerCard.getByRole('link', { name: ACCOUNTS.ali.phone })).toHaveAttribute('href', `tel:${ACCOUNTS.ali.phone}`);
  const delivery = page.getByRole('region', { name: 'Delivery address' });
  await expect(delivery).toContainText('Ali Details');
  await expect(delivery).toContainText('12 Detail Road, Sahiwal 57000');
});

test('later product edits do not change the order (historical data)', async ({ page, request }) => {
  const admin = await token(request, 'admin');
  const edited = await request.put('/api/products/3', {
    headers: { Authorization: `Bearer ${admin}` },
    multipart: { 'product[name]': 'Geometry Box Deluxe', 'product[pack_price]': '990', 'product[pack_discounted_price]': '' },
  });
  expect(edited.ok()).toBe(true);

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${placedId}`);
  const pack = items(page).nth(0);
  await expect(pack).toContainText('Geometry Box');
  await expect(pack).not.toContainText('Deluxe');
  await expect(pack).toContainText('1 × ₨850 per pack');
  await expect(pack.locator('s')).toHaveText('₨900');
  await expect(page.getByRole('region', { name: 'Summary' })).toContainText('Total₨1,339');
});

test('seeded orders: two items, sizes kept as text, a deleted product, no address', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);

  await page.goto('/admin/orders/1');
  await expect(items(page)).toHaveCount(2);
  await expect(items(page).nth(0)).toContainText('Blue Ball Pen');
  await expect(items(page).nth(0)).toContainText('2 × ₨50 per piece');
  await expect(items(page).nth(1)).toContainText('Geometry Box');
  const summary = page.getByRole('region', { name: 'Summary' });
  await expect(summary).toContainText('Subtotal₨200');
  await expect(summary).toContainText('Total₨289');
  // Older orders recorded no price before discount: no discount line.
  await expect(summary).not.toContainText('Discount');
  await expect(summary).toContainText('Same day, 11:00 AM - 12:00 PM');
  await expect(page.getByRole('region', { name: 'Delivery address' })).toContainText('House 1, Street 2, Sahiwal, Sahiwal 57000');

  // Order 3 kept its size apart from the name; order 12's size (A3) is no longer active.
  await page.goto('/admin/orders/3');
  await expect(items(page).nth(0).getByRole('list', { name: 'What was chosen' })).toContainText('Size: Small');
  await page.goto('/admin/orders/12');
  await expect(items(page).nth(0).getByRole('list', { name: 'What was chosen' })).toContainText('Size: A3');

  // Order 5's product no longer exists.
  await page.goto('/admin/orders/5');
  await expect(items(page).nth(0)).toContainText('Discontinued Pen');
  await expect(items(page).nth(0)).toContainText('This product no longer exists.');
  await expect(items(page).nth(0).getByRole('link', { name: 'View product' })).toHaveCount(0);

  // Order 6 was saved without an address.
  await page.goto('/admin/orders/6');
  await expect(page.getByRole('region', { name: 'Delivery address' })).toContainText('No delivery address was saved with this order.');
});

test('a missing order, and an order changing status from its page', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  for (const id of ['99999', 'not-an-id']) {
    await page.goto(`/admin/orders/${id}`);
    await expect(page.locator('main').getByRole('alert')).toContainText('This order could not be found.');
  }

  await page.goto(`/admin/orders/${placedId}`);
  const update = page.waitForResponse((response) => response.url().endsWith(`/api/orders/${placedId}`) && response.request().method() === 'PUT');
  await page.getByRole('combobox', { name: `Status of order ${placedId}` }).selectOption('on-the-way');
  expect((await update).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole('combobox', { name: `Status of order ${placedId}` })).toHaveValue('on-the-way');
});

test('only admins: stock managers and customers are refused by the API, not only the page', async ({ page, request }) => {
  const stockManager = await token(request, 'stockManager');
  const customer = await token(request, 'customer');
  const superAdmin = await token(request, 'superAdmin');

  const asStockManager = await request.get('/api/admin/orders/1', { headers: { Authorization: `Bearer ${stockManager}` } });
  expect(asStockManager.status()).toBe(403);
  // Refused before the lookup: a missing order is also 403, so ids can't be probed.
  expect((await request.get('/api/admin/orders/99999', { headers: { Authorization: `Bearer ${stockManager}` } })).status()).toBe(403);
  // A customer, even for their own order, and no token at all.
  expect((await request.get('/api/admin/orders/1', { headers: { Authorization: `Bearer ${customer}` } })).status()).toBe(401);
  expect((await request.get('/api/admin/orders/1')).status()).toBe(401);
  const body = await asStockManager.text();
  expect(body).not.toContain('Ali');

  const asSuperAdmin = await request.get('/api/admin/orders/1', { headers: { Authorization: `Bearer ${superAdmin}` } });
  expect(asSuperAdmin.status()).toBe(200);

  await loginAdmin(page, ACCOUNTS.stockManager.username, ACCOUNTS.stockManager.password);
  await page.goto('/admin/orders/1');
  await expect(page.locator('main')).toContainText('This page is for admins only.');
  await expect(page.locator('main')).not.toContainText('Blue Ball Pen');
});

test('the list, the dashboard and phones lead to the order page', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);

  await page.goto('/admin/orders');
  const view = page.getByRole('link', { name: /^View order #\d+$/ }).first();
  await expect(view).toBeVisible();
  const id = (await view.getAttribute('aria-label'))!.match(/#(\d+)$/)![1];
  await view.click();
  await expect(page).toHaveURL(`/admin/orders/${id}`);
  await expect(page.getByRole('heading', { name: `Order #${id}` })).toBeVisible();

  await page.goto('/admin/dashboard');
  const recent = page.getByRole('link', { name: /^#\d+ · / }).first();
  await expect(recent).toBeVisible();
  const recentId = (await recent.innerText()).match(/^#(\d+)/)![1];
  await recent.click();
  await expect(page).toHaveURL(`/admin/orders/${recentId}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/orders');
  await page
    .getByRole('link', { name: `View order #${id}` })
    .last()
    .click();
  await expect(page).toHaveURL(`/admin/orders/${id}`);

  await page.goto(`/admin/orders/${placedId}`);
  await expect(items(page)).toHaveCount(3);
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('order-details-390.png'), fullPage: true });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload();
  await expect(items(page)).toHaveCount(3);
  expect(await noHorizontalScroll(page)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('order-details-1280.png'), fullPage: true });
});
