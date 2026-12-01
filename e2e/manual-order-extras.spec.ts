import { expect, test } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCity, fitsWidth, loginAdmin, ordering, resetData } from './support';

// Manual (phone) orders: staff may give a line an extra discount on top of the product's own, in
// rupees or as a percentage. Only the manual order page offers it and only the admin's order page
// shows it; the order is placed as Approved. Customers can't send one. Approved is a status of its own.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

test('staff take a phone order with a 10% extra discount on a line: placed as Approved, shown on the order page', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders/new');
  await page.getByPlaceholder('Search products...').fill('Blue Ball Pen');
  await page.getByRole('button', { name: 'Add Blue Ball Pen' }).click();
  const line = page.getByRole('complementary').getByRole('listitem').filter({ hasText: 'Blue Ball Pen' });
  await line.getByRole('button', { name: 'One more Blue Ball Pen' }).click();

  await line.getByLabel('Extra discount on Blue Ball Pen as').selectOption('percent');
  await line.getByLabel('Extra discount (optional)').fill('150');
  await expect(line).toContainText('The extra discount can be at most 100%.');
  await line.getByLabel('Extra discount (optional)').fill('10');
  await expect(line).toContainText('₨45 each after the extra discount (₨5 off)');
  await expect(page.getByRole('complementary')).toContainText('Extra discounts');
  await expect(page.getByRole('complementary')).toContainText('−₨10');

  await page.locator('#name').fill('Phone Customer');
  await page.locator('#phone').fill('03111234567');
  await page.locator('#address').fill('Shop 4, Urdu Bazaar, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  await page
    .getByRole('button', { name: /Today|Tomorrow/ })
    .first()
    .click();
  expect(await fitsWidth(page)).toBe(true);
  await page.getByRole('button', { name: 'Create order' }).click();
  await expect(page).toHaveURL(/\/admin\/orders\/\d+$/, { timeout: 15_000 });

  const main = page.locator('main');
  await expect(main).toContainText('Approved');
  await expect(main).toContainText('Extra discount: 10% (₨5 off each piece)');
  await expect(main).toContainText('₨90');
});

test('the order JSON: approved, the line charged after the discount; customers and guests cannot send one', async ({ request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  const list = await (await request.get('/api/orders', { headers: admin })).json();
  const id = (list.orders ?? list)[0].id;
  const details = await (await request.get(`/api/admin/orders/${id}`, { headers: admin })).json();
  expect(details.status).toBe('approved');
  expect(details.items[0]).toMatchObject({ quantity: 2, unitPrice: 45, originalPrice: 50, extraDiscount: { type: 'percent', value: 10, amount: 5 } });
  expect(details.subtotal).toBe(90);

  const { options } = await ordering(request);
  const item = { id: 1, product_id: 1, quantity: 1, extraDiscount: { type: 'flat', value: 10 } };
  const address = { name: 'Ali Customer', email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: 'House 1, Street 2, Sahiwal', city: 'Sahiwal' };
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  const customer = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  const refused = await request.post('/api/orders', {
    headers: customer,
    data: { items: [item], shippingAddress: address, paymentMethod: 'cod', deliverySlot: options[0].id },
  });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).errors).toEqual(['An extra discount can only be given on a manual order by staff.']);
  const guest = await request.post('/api/orders', {
    data: { guest: true, items: [item], shippingAddress: { ...address, email: '' }, paymentMethod: 'cod', deliverySlot: options[0].id },
  });
  expect(guest.status()).toBe(422);

  // A customer's order (without one) is Pending, as before.
  const placed = await request.post('/api/orders', {
    headers: customer,
    data: { items: [{ id: 1, quantity: 1 }], shippingAddress: address, paymentMethod: 'cod', deliverySlot: options[0].id },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const own = await (await request.get(`/api/admin/orders/${(await placed.json()).orderId}`, { headers: admin })).json();
  expect(own.status).toBe('pending');
  expect(own.items[0]).not.toHaveProperty('extraDiscount');
});

test('Approved is a status the admin can set and filter by', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  await expect(page.getByRole('definition').filter({ hasText: '₨' }).first()).toBeVisible();
  await expect(page.locator('dl[aria-label="Sales"]')).toContainText('Approved');
  const select = page.getByLabel(/^Status of order/).first();
  await expect(select.locator('option[value="approved"]')).toHaveText('Approved');
});
