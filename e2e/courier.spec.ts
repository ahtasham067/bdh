import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, adminToken, fitsWidth, loginAdmin, loginCustomer, ordering, resetData } from './support';

// Courier booking from the admin's order page (docs/COURIER.md), against the test stack's mock courier
// (COURIER_PROVIDER=mock; city "999" is unknown to it, over 30 kg is refused, "[duplicate]" in the
// instructions is a duplicate, and each refresh moves a parcel one step). The cash the rider collects
// is the order's own total, never what a request says; one active booking per order; staff without the
// Orders section are refused; Vercel Cron refreshes booked parcels.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const CRON_SECRET = 'cron-parity-secret-0123456789abcdef'; // gitleaks:allow (the test stack's, scripts/parity/lib/stack.ts)
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function tokenOf(request: APIRequestContext, username: string, password: string): Promise<string> {
  const response = await request.post('/api/admin/login', { data: { username, password } });
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

/** A new cash on delivery order of Sara's; its id and total. */
async function saraOrder(request: APIRequestContext): Promise<{ id: string; total: number }> {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.sara.email, password: ACCOUNTS.sara.password } });
  const headers = bearer(((await login.json()) as { token: string }).token);
  const { options } = await ordering(request);
  const placed = await request.post('/api/orders', {
    headers,
    data: {
      items: [{ id: 3, product_id: 3, quantity: 2 }],
      shippingAddress: { name: 'Sara Customer', email: ACCOUNTS.sara.email, phone: ACCOUNTS.sara.phone, address: 'Flat 5, Gulberg', city: 'Lahore' },
      paymentMethod: 'cod',
      deliverySlot: options[0].id,
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const id = String((await placed.json()).orderId);
  const order = await (await request.get(`/api/orders/${id}`, { headers })).json();
  return { id, total: Number(order.total) };
}

let booked = { id: '', total: 0 };

test('staff book an order with the courier from its page, then refresh it, print its label', async ({ page, request }) => {
  booked = await saraOrder(request);
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${booked.id}`);
  const card = page.getByRole('region', { name: 'Courier' });
  await expect(card).toContainText('Book with Leopards Courier (test)');
  await expect(card).toContainText(`The rider collects ₨${booked.total.toLocaleString('en-PK')}`);

  await card.getByLabel('City').selectOption({ label: 'Lahore' });
  await card.getByLabel('Weight (kg)').fill('1.5');
  await card.getByLabel('Parcels').fill('2');
  await card.getByRole('button', { name: 'Estimate the charge' }).click();
  // ₨150 for the first kg, ₨80 for the second, plus 1% of the cash collected.
  await expect(card).toContainText(`The courier charges about ₨${230 + Math.round(booked.total * 0.01)}`);
  await card.getByLabel('Instructions for the courier').fill('Call before delivery');
  await card.getByRole('button', { name: 'Book on Leopards' }).click();

  await expect(card).toContainText(/CN MK\d{10}/);
  await expect(card).toContainText('To Lahore · 1.5 kg · 2 parcels');
  expect(await fitsWidth(page)).toBe(true);
  const cn = (await card.textContent())!.match(/MK\d{10}/)![0];

  await card.getByRole('button', { name: 'Refresh' }).click();
  await expect(card.getByRole('list', { name: 'Tracking' })).toContainText('Picked up');

  const label = await page.context().newPage();
  await label.goto(`/admin/orders/${booked.id}/label`);
  const article = label.getByRole('article', { name: 'Parcel label' });
  await expect(article).toContainText(cn);
  await expect(article).toContainText(`Order BDH-${booked.id}`);
  await expect(article).toContainText('Sara Customer');
  await expect(article).toContainText('Call before delivery');
  await expect(article).toContainText(`₨${booked.total.toLocaleString('en-PK')}`);
  await label.close();

  // Picked up: too late to cancel.
  await card.getByRole('button', { name: 'Cancel booking' }).click();
  await expect(card).toContainText('it can no longer be cancelled');
});

test('the customer sees the courier, the consignment number and where the parcel is', async ({ page }) => {
  await loginCustomer(page, ACCOUNTS.sara.email, ACCOUNTS.sara.password);
  await page.goto(`/order-confirmation/${booked.id}`);
  await expect(page.getByText('Your parcel', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Parcel tracking' })).toContainText('Picked up');
  await page.goto('/orders');
  await expect(page.locator('main')).toContainText(/Leopards Courier \(test\) · CN MK\d{10} · Picked up/);
});

test('one booking at a time, the cash from the order, the courier refusals in words', async ({ request }) => {
  const headers = bearer(await adminToken(request));
  const book = (id: string, data: Record<string, unknown>) => request.post(`/api/admin/orders/${id}/shipment`, { headers, data });

  // Already booked.
  const again = await book(booked.id, { cityId: '2', weightKg: 1 });
  expect(again.status()).toBe(422);
  expect(await again.json()).toMatchObject({ code: 'already_booked' });

  const order = await saraOrder(request);
  // An unknown city, too heavy, a duplicate: refused, and the order can still be booked.
  for (const [data, code] of [
    [{ cityId: '999', weightKg: 1 }, 'invalid_city'],
    [{ cityId: '2', weightKg: 31 }, 'refused'],
    [{ cityId: '2', weightKg: 1, instructions: 'Again [duplicate]' }, 'duplicate'],
    [{ cityId: '77', weightKg: 1 }, 'invalid_city'],
  ] as const) {
    const response = await book(order.id, data);
    expect(response.status(), JSON.stringify(data)).toBe(422);
    expect(await response.json()).toMatchObject({ code });
  }
  const invalid = await book(order.id, { cityId: '', weightKg: 'heavy', pieces: 0 });
  expect(await invalid.json()).toMatchObject({
    errors: ["Choose the city from the courier's list.", 'Enter the weight in kg, from 0.01 to 100.', 'Enter the number of parcels, from 1 to 100.'],
  });

  // The cash to collect is the order's total, whatever the request says.
  const ok = await book(order.id, { cityId: '1', weightKg: '0.5', codAmount: 1 });
  expect(ok.status(), await ok.text()).toBe(201);
  const { shipment } = await ok.json();
  expect(shipment).toMatchObject({ status: 'booked', codAmount: order.total, weightKg: 0.5, pieces: 1, city: { id: '1', name: 'Sahiwal' } });

  // Before pickup it can be cancelled, and then booked again.
  const cancelled = await request.post(`/api/admin/orders/${order.id}/shipment/cancel`, { headers });
  expect(cancelled.status(), await cancelled.text()).toBe(200);
  expect((await cancelled.json()).shipment).toMatchObject({ status: 'cancelled', courierStatus: 'Cancelled' });
  expect((await book(order.id, { cityId: '1', weightKg: 1 })).status()).toBe(201);
});

test('a pickup order is never booked with the courier; changed to a delivery, it is', async ({ request }) => {
  const placed = await request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: { name: 'Pickup Guest', phone: '0300 4567822' },
      paymentMethod: 'cod',
      deliveryType: 'pickup',
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const { orderId } = await placed.json();
  const headers = bearer(await adminToken(request));
  const state = await (await request.get(`/api/admin/orders/${orderId}/shipment`, { headers })).json();
  expect(state).toMatchObject({
    enabled: true,
    problem: 'This order is collected from the shop. Change it to a delivery first to send it by courier.',
    shipment: null,
  });
  const refused = await request.post(`/api/admin/orders/${orderId}/shipment`, { headers, data: { cityId: '2', weightKg: 1 } });
  expect(await refused.json()).toMatchObject({ code: 'not_bookable' });

  const changed = await request.put(`/api/admin/orders/${orderId}/delivery`, {
    headers,
    data: { deliveryType: 'delivery', city: 'Lahore', address: 'House 1, Gulberg' },
  });
  expect(changed.status(), await changed.text()).toBe(200);
  const { total } = await changed.json();
  const ok = await request.post(`/api/admin/orders/${orderId}/shipment`, { headers, data: { cityId: '2', weightKg: 1 } });
  expect(ok.status(), await ok.text()).toBe(201);
  expect((await ok.json()).shipment.codAmount).toBe(total);
  // Booked: its delivery no longer changes until the booking is cancelled.
  const locked = await request.put(`/api/admin/orders/${orderId}/delivery`, { headers, data: { deliveryType: 'pickup' } });
  expect(locked.status()).toBe(422);
  expect((await locked.json()).message).toBe('This order is booked with the courier. Cancel the booking first, then change its delivery.');
});

test('staff without the Orders section, and the stock manager, are refused', async ({ request }) => {
  const owner = bearer(await tokenOf(request, ACCOUNTS.superAdmin.username, ACCOUNTS.superAdmin.password));
  const created = await request.post('/api/admin/staff', {
    headers: owner,
    data: { username: 'courierless', email: 'courierless@example.com', password: 'counterpass1', role: 'staff', permissions: ['products'] },
  });
  expect(created.status(), await created.text()).toBe(201);
  for (const token of [
    await tokenOf(request, 'courierless', 'counterpass1'),
    await tokenOf(request, ACCOUNTS.stockManager.username, ACCOUNTS.stockManager.password),
  ]) {
    const headers = bearer(token);
    const statuses = await Promise.all([
      request.get(`/api/admin/orders/${booked.id}/shipment`, { headers }),
      request.post(`/api/admin/orders/${booked.id}/shipment`, { headers, data: { cityId: '2', weightKg: 1 } }),
      request.post(`/api/admin/orders/${booked.id}/shipment/refresh`, { headers }),
      request.post(`/api/admin/orders/${booked.id}/shipment/cancel`, { headers }),
      request.post(`/api/admin/orders/${booked.id}/shipment/tariff`, { headers, data: { cityId: '2', weightKg: 1 } }),
      request.get('/api/admin/courier/cities', { headers }),
    ]);
    expect(statuses.map((response) => response.status())).toEqual([403, 403, 403, 403, 403, 403]);
  }
  expect((await request.get(`/api/admin/orders/${booked.id}/shipment`)).status()).toBe(401);
});

test('the courier sync refreshes booked parcels not checked lately, with the cron secret only', async ({ request }) => {
  expect((await request.get('/api/cron/courier-sync')).status()).toBe(401);
  expect((await request.get('/api/cron/courier-sync', { headers: bearer('wrong-secret-0123456789') })).status()).toBe(401);
  const response = await request.get('/api/cron/courier-sync', { headers: bearer(CRON_SECRET) });
  expect(response.status(), await response.text()).toBe(200);
  const result = await response.json();
  expect(result).toMatchObject({ courier: 'mock', failed: 0 });
  // The parcels booked above and never checked since.
  expect(result.synced).toBeGreaterThanOrEqual(1);

  // This one was refreshed by staff a moment ago: it waits 25 minutes for the next check.
  const headers = bearer(await adminToken(request));
  const { shipment } = await (await request.get(`/api/admin/orders/${booked.id}/shipment`, { headers })).json();
  expect(shipment.courierStatus).toBe('Picked up');
  expect(shipment.lastSyncedAt).not.toBeNull();
  const again = await (await request.get('/api/cron/courier-sync', { headers: bearer(CRON_SECRET) })).json();
  expect(again.synced).toBe(0);
});
