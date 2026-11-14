import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseUrgent, loginAdmin, loginCustomer, ordering, putSchedule, putSettings, resetData, URGENT } from './support';

// Store → Delivery times: the admin's slots and order cutoff, kept after a reload, offered at checkout
// and enforced by the server. The test stack's clock reads 08:00 (scripts/parity/lib/stack.ts), Sahiwal
// time, today's date. Orders already placed keep the time they were given.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);

const order = (deliverySlot: string) => ({
  items: [{ id: 3, quantity: 1 }],
  shippingAddress: { name: 'Ali', email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: 'House 1, Sahiwal' },
  paymentMethod: 'cod',
  deliverySlot,
});

async function customerToken(page: Page): Promise<string> {
  const response = await page.request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  return ((await response.json()) as { token: string }).token;
}

let earlierOrder = '';

test('an order placed before keeps its delivery time', async ({ page }) => {
  const { today } = await ordering(page.request);
  const response = await page.request.post('/api/orders', { headers: { Authorization: `Bearer ${await customerToken(page)}` }, data: order(`${today} 15:00-16:00`) });
  expect(response.status(), await response.text()).toBe(201);
  earlierOrder = (await response.json()).orderId;
});

test('the admin changes the slots and the cutoff; they stay after a reload', async ({ page }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/delivery-times');
  await expect(page.getByLabel('Slot 1 start')).toHaveValue('11:00');
  await expect(page.getByLabel('Slot 2 end')).toHaveValue('16:00');

  // An end before its start, and an overlap, are refused.
  await page.getByLabel('Slot 2 end').fill('14:00');
  await page.getByRole('button', { name: 'Save delivery times' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Time 2: the end time must be after the start time.');
  await page.getByLabel('Slot 2 start').fill('11:30');
  await page.getByLabel('Slot 2 end').fill('13:00');
  await page.getByRole('button', { name: 'Save delivery times' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText("overlap. Delivery times can't overlap.");

  // Slot 1 off, slot 2 at 15:00–17:00, a new evening slot, a 30-minute cutoff.
  await page.getByLabel('Slot 2 start').fill('15:00');
  await page.getByLabel('Slot 2 end').fill('17:00');
  await page.getByRole('checkbox', { name: 'Offered' }).first().uncheck();
  await page.getByRole('button', { name: 'Add time slot' }).click();
  await page.getByLabel('Slot 3 start').fill('18:00');
  await page.getByLabel('Slot 3 end').fill('19:30');
  await page.getByLabel(/Customers must order at least/).fill('30');
  await page.getByRole('button', { name: 'Save delivery times' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Slot 2 start')).toHaveValue('15:00');
  await expect(page.getByLabel('Slot 2 end')).toHaveValue('17:00');
  await expect(page.getByLabel('Slot 3 end')).toHaveValue('19:30');
  await expect(page.getByRole('checkbox', { name: 'Offered' }).first()).not.toBeChecked();
  await expect(page.getByLabel(/Customers must order at least/)).toHaveValue('30');
  await expect(page.getByRole('region', { name: 'What customers can choose now' })).toContainText('Today, 3:00 - 5:00 PM');
});

test('checkout offers exactly those times, and the server takes only them', async ({ page }) => {
  const { today, options } = await ordering(page.request);
  expect(options.map((option) => option.id)).toEqual([`${today} 15:00-17:00`, `${today} 18:00-19:30`]);

  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await putSettings(page.request, URGENT);
  await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
  // Normal delivery has no time; urgent delivery offers the slots.
  await expect(page.locator('main button[aria-pressed]').filter({ hasText: /Delivery/ })).toHaveCount(0);
  await chooseUrgent(page);
  const slots = page.locator('main button[aria-pressed]').filter({ hasText: /Delivery/ });
  await expect(slots).toHaveCount(2);
  await expect(slots.nth(0)).toContainText('3:00 - 5:00 PM');
  await expect(slots.nth(1)).toContainText('6:00 - 7:30 PM');
  await expect(slots.nth(1)).toContainText('Evening Delivery');

  // Straight to the API: a switched-off slot, an old value for it, and a made-up time are refused.
  const headers = { Authorization: `Bearer ${await customerToken(page)}` };
  for (const slot of [`${today} 11:00-12:00`, 'today-11:00-AM', 'Today 6pm']) {
    const refused = await page.request.post('/api/orders', { headers, data: order(slot) });
    expect(refused.status(), slot).toBe(422);
    expect(await refused.json()).toMatchObject({ code: 'slot_unavailable', message: 'That delivery time is no longer available. Please choose another one.' });
  }
  const placed = await page.request.post('/api/orders', { headers, data: order(`${today} 18:00-19:30`) });
  expect(placed.status(), await placed.text()).toBe(201);
});

test('a cutoff past a slot closes it for today', async ({ page }) => {
  // 08:00 now: with a 7-hour cutoff, 15:00 is closed and 18:00 still open.
  await putSchedule(page.request, { deliveryLeadMinutes: 420 });
  const { today, options } = await ordering(page.request);
  expect(options.map((option) => option.id).slice(0, 1)).toEqual([`${today} 18:00-19:30`]);
  const refused = await page.request.post('/api/orders', { headers: { Authorization: `Bearer ${await customerToken(page)}` }, data: order(`${today} 15:00-17:00`) });
  expect(refused.status()).toBe(422);
});

test('the earlier order still reads as placed; removing every slot is refused', async ({ page }) => {
  const details = await (await page.request.get(`/api/admin/orders/${earlierOrder}`, { headers: { Authorization: `Bearer ${await adminToken(page.request)}` } })).json();
  expect(details.deliverySlot).toMatch(/^\d{4}-\d{2}-\d{2} 15:00-16:00$/);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${earlierOrder}`);
  await expect(page.locator('main')).toContainText(/, 3:00 - 4:00 PM/);

  const empty = await page.request.put('/api/admin/schedule', { headers: { Authorization: `Bearer ${await adminToken(page.request)}` }, data: { deliverySlots: [] } });
  expect(empty.status()).toBe(422);
  // Customers can't change the schedule.
  const customer = await page.request.put('/api/admin/schedule', { headers: { Authorization: `Bearer ${await customerToken(page)}` }, data: { deliveryLeadMinutes: 0 } });
  expect([401, 403]).toContain(customer.status());
});
