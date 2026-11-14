import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, adminToken, contrastProblems, fitsWidth, loginAdmin, loginCustomer, ordering, putSchedule, resetData } from './support';

// Store → Days off: on a day off (a date, or a weekday every week) the website says so once, browsing
// stays open, the cart and checkout wait, and the server refuses online orders however they are sent;
// staff can still enter a phone order. Delivery times never fall on a day off. Orders already placed
// are kept as they were. The test stack's clock reads 08:00 Sahiwal time, today's date.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const REASON = 'Closed for a family wedding.';

const order = (deliverySlot: string, extra: Record<string, unknown> = {}) => ({
  items: [{ id: 3, quantity: 1 }],
  shippingAddress: { name: 'Ali Customer', email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: 'House 1, Street 2, Sahiwal' },
  paymentMethod: 'cod',
  deliverySlot,
  ...extra,
});

async function customerHeaders(request: APIRequestContext) {
  const response = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  return { Authorization: `Bearer ${((await response.json()) as { token: string }).token}` };
}

const addDays = (date: string, days: number) => {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};

let earlier: { id: string; status: string; deliverySlot: string } = { id: '', status: '', deliverySlot: '' };

test('an order placed before the day off', async ({ request }) => {
  const { today } = await ordering(request);
  const response = await request.post('/api/orders', { headers: await customerHeaders(request), data: order(`${today} 15:00-16:00`) });
  expect(response.status(), await response.text()).toBe(201);
  const id = (await response.json()).orderId;
  const details = await (await request.get(`/api/admin/orders/${id}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
  earlier = { id, status: details.status, deliverySlot: details.deliverySlot };
});

test('closed today: told once, browsing open, cart and checkout wait, every online order refused', async ({ page, request }) => {
  const { today } = await ordering(request);
  await putSchedule(request, { closureDates: [{ date: today, reason: REASON }] });
  expect(await ordering(request)).toMatchObject({ open: false, message: REASON });

  // Browsing: the products are there, with the notice under the header.
  await page.goto('/products');
  const notice = page.getByRole('status', { name: 'The shop is closed today' });
  await expect(notice).toContainText(`${REASON} Orders open again tomorrow. You can still browse the shop.`);
  await expect(page.locator('main').getByRole('link', { name: 'Blue Ball Pen', exact: true }).first()).toBeVisible();
  // Seen once: OK hides it on the following pages too.
  await notice.getByRole('button', { name: 'OK' }).click();
  await expect(notice).toHaveCount(0);
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('status', { name: 'The shop is closed today' })).toHaveCount(0);

  // The cart keeps the products but waits.
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/cart');
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'The shop is closed today' })).toContainText(REASON);
  await expect(page.locator('main').getByRole('button', { name: 'Proceed to checkout' })).toBeDisabled();

  // Checkout (an old link) too.
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'The shop is closed today' })).toContainText(REASON);
  await expect(page.getByRole('button', { name: 'Place order' })).toBeDisabled();

  // Straight to the API: a customer's order and a guest's are refused, with the message.
  const customer = await request.post('/api/orders', { headers: await customerHeaders(request), data: order(`${addDays(today, 1)} 11:00-12:00`) });
  expect(customer.status()).toBe(422);
  expect(await customer.json()).toMatchObject({ code: 'store_closed', message: `${REASON} Orders open again tomorrow.` });
  const guest = await request.post('/api/orders', { data: order(`${addDays(today, 1)} 11:00-12:00`, { guest: true, shippingAddress: { name: 'Guest Buyer', phone: '03335550101', email: '', address: 'House 9, Street 4, Sahiwal' } }) });
  expect(guest.status()).toBe(422);
  expect((await guest.json()).code).toBe('store_closed');
});

test('staff can still enter a phone order on a day off, told the shop is closed', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders/new');
  await expect(page.locator('main').getByRole('status').filter({ hasText: 'The shop is closed today' })).toContainText("Customers can't order online today");
  const { options } = await ordering(request);
  const manual = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${await adminToken(request)}` },
    data: order(options[0].id, { adminCreated: true, shippingAddress: { name: 'Phone Customer', email: 'phone.customer@example.com', phone: '03335550102', address: 'House 3, Sahiwal' } }),
  });
  expect(manual.status(), await manual.text()).toBe(201);
});

test('the notice reads well on a phone and at night', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/products');
  const notice = page.getByRole('status', { name: 'The shop is closed today' });
  await expect(notice).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);
  expect(await contrastProblems(page)).toEqual([]);
});

test('a weekly day off works the same, with its own message', async ({ request }) => {
  const { today } = await ordering(request);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  await putSchedule(request, { closureDates: [], closedWeekdays: [weekday], weeklyClosureMessage: 'We rest one day a week.' });
  expect(await ordering(request)).toMatchObject({ open: false, message: 'We rest one day a week.' });
  const refused = await request.post('/api/orders', { headers: await customerHeaders(request), data: order(`${addDays(today, 1)} 11:00-12:00`) });
  expect((await refused.json()).code).toBe('store_closed');
});

test('a closed tomorrow is never offered as a delivery day', async ({ request }) => {
  const { today } = await ordering(request);
  const tomorrow = addDays(today, 1);
  // Today's slots closed already (a 10-hour cutoff at 08:00), tomorrow off: the day after is offered.
  await putSchedule(request, { closedWeekdays: [], closureDates: [{ date: tomorrow, reason: null }], deliveryLeadMinutes: 600 });
  const { open, options } = await ordering(request);
  expect(open).toBe(true);
  expect(new Set(options.map((option) => option.id.slice(0, 10)))).toEqual(new Set([addDays(today, 2)]));
  const refused = await request.post('/api/orders', { headers: await customerHeaders(request), data: order(`${tomorrow} 15:00-16:00`) });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).message).toMatch(/^The shop is closed on .+, so there is no delivery that day\. Please choose another delivery day\.$/);
});

test('removing the day off opens ordering again; the earlier order is unchanged', async ({ request }) => {
  await putSchedule(request, { closureDates: [], deliveryLeadMinutes: 60 });
  const { open, today } = await ordering(request);
  expect(open).toBe(true);
  const placed = await request.post('/api/orders', { headers: await customerHeaders(request), data: order(`${today} 15:00-16:00`) });
  expect(placed.status(), await placed.text()).toBe(201);
  const details = await (await request.get(`/api/admin/orders/${earlier.id}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
  expect({ id: earlier.id, status: details.status, deliverySlot: details.deliverySlot }).toEqual(earlier);
});

test('the Days off page: a date and a weekly day, kept after a reload, and removed again', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/days-off');
  await expect(page.getByRole('status').filter({ hasText: 'the shop takes orders' })).toBeVisible();
  const { today } = await ordering(page.request);
  const date = addDays(today, 3);
  await page.getByLabel('Date').fill(date);
  await page.getByLabel('Reason for customers (optional)').fill('Stock-taking');
  await page.getByRole('button', { name: 'Add day off' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved. The shop is closed on' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Friday' }).check();
  await page.getByLabel('Message for customers (optional)').fill('Closed on Fridays.');
  await page.getByRole('button', { name: 'Save weekly days off' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved. The shop takes no orders on Fridays.' })).toBeVisible();

  await page.reload();
  const planned = page.getByRole('list', { name: 'Planned days off' });
  await expect(planned).toContainText('Stock-taking');
  await expect(page.getByRole('checkbox', { name: 'Friday' })).toBeChecked();
  await expect(page.getByLabel('Message for customers (optional)')).toHaveValue('Closed on Fridays.');

  await planned.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No single days off are planned.')).toBeVisible();
  // Every day closed is refused.
  for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Saturday', 'Sunday']) await page.getByRole('checkbox', { name: day }).check();
  await page.getByRole('button', { name: 'Save weekly days off' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Leave at least one day of the week open.');
  expect(await fitsWidth(page)).toBe(true);
});
