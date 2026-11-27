import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { guestActor, requestHash } from '../lib/idempotency';
import { ACCOUNTS, adminToken, chooseCity, loginAdmin, loginCustomer, resetData } from './support';

// Order integrity for the mobile app (milestone M0b): an Idempotency-Key makes a retried tap one order
// (lib/server/idempotency.ts), a customer's order needs a valid Pakistani mobile but no email, and a
// delivered order is final (the API, the database and the admin pages). The test stack makes its own
// IDEMPOTENCY_SECRET and knows the CRON_SECRET below (scripts/parity/lib/stack.ts).
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const CONTROL_URL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';
const CRON_SECRET = 'cron-parity-secret-0123456789abcdef'; // the test stack's fake value: gitleaks:allow
const PHONE_MESSAGE = 'Please enter a valid Pakistani mobile number, like 0300 1234567.';
const DELIVERED = "This order is delivered, so it can't be changed.";
const GEOMETRY_BOX = 3;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const keyed = (key: string, headers: Record<string, string> = {}) => ({ ...headers, 'Idempotency-Key': key });

async function customerToken(request: APIRequestContext): Promise<string> {
  const response = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.ali.email, password: ACCOUNTS.ali.password } });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

const ADDRESS = { name: 'Ali Customer', email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: 'House 1, Street 2, Sahiwal', city: 'Sahiwal' };

function customerOrder(overrides: Record<string, unknown> = {}) {
  return { items: [{ id: GEOMETRY_BOX, quantity: 1 }], shippingAddress: ADDRESS, paymentMethod: 'cod', deliveryOption: 'normal', ...overrides };
}

function guestOrder(phone: string, overrides: Record<string, unknown> = {}) {
  return {
    guest: true,
    items: [{ id: GEOMETRY_BOX, quantity: 1 }],
    shippingAddress: { name: 'Retry Guest', phone, address: 'House 1, Street 2, Model Town', city: 'Sahiwal' },
    paymentMethod: 'cod',
    deliveryOption: 'normal',
    ...overrides,
  };
}

const place = (request: APIRequestContext, data: unknown, headers: Record<string, string> = {}) => request.post('/api/orders', { data, headers });

async function orderCount(request: APIRequestContext, admin: string): Promise<number> {
  const response = await request.get('/api/orders?perPage=1', { headers: bearer(admin) });
  return ((await response.json()) as { pagination: { totalCount: number } }).pagination.totalCount;
}

async function stockOf(request: APIRequestContext, admin: string, productId: number): Promise<number> {
  return Number(((await (await request.get(`/api/products/${productId}`, { headers: bearer(admin) })).json()) as { stock: number }).stock);
}

/** The WhatsApp confirmations the Graph mock received for an order. */
async function confirmationsFor(orderId: string): Promise<number> {
  const sent = (await (await fetch(`${CONTROL_URL}/whatsapp`)).json()) as {
    type: string;
    body: { template?: { components: { parameters: { text?: string }[] }[] } };
  }[];
  return sent.filter((message) => message.type === 'template' && message.body.template?.components[0].parameters[1].text === `#${orderId}`).length;
}

/** A claim of `key` as if its request were still running (or `ageHours` old), by the test stack's control. */
async function hold(claim: { actor: string; key: string; requestHash: string; scope: 'orders' | 'payments_start'; ageHours?: number }) {
  const response = await fetch(`${CONTROL_URL}/order-requests/hold`, { method: 'POST', body: JSON.stringify(claim) });
  expect(response.ok, await response.text()).toBe(true);
}

test.describe('Idempotency-Key', () => {
  test("a guest's retry gets the same order and link: one order, one WhatsApp message, the stock taken once", async ({ request }) => {
    const admin = await adminToken(request);
    const orders = await orderCount(request, admin);
    const stock = await stockOf(request, admin, GEOMETRY_BOX);
    const key = randomUUID();
    const data = guestOrder('0300 7654000');

    const first = await place(request, data, keyed(key));
    expect(first.status()).toBe(201);
    expect(first.headers()['idempotent-replayed']).toBeUndefined();
    const placed = (await first.json()) as { orderId: string; guestToken: string };
    expect(placed).toEqual({ orderId: expect.any(String), guestToken: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });

    // The retry after a lost answer: the same key (any case) and body (its keys in another order).
    const reordered = Object.fromEntries(Object.entries(data).reverse());
    const again = await place(request, reordered, keyed(key.toUpperCase()));
    expect(again.status()).toBe(201);
    expect(again.headers()['idempotent-replayed']).toBe('true');
    expect(await again.json()).toEqual(placed);

    expect(await orderCount(request, admin)).toBe(orders + 1);
    expect(await stockOf(request, admin, GEOMETRY_BOX)).toBe(stock - 1);
    // The token given back opens the order's link.
    expect((await request.post(`/api/orders/${placed.orderId}/guest`, { data: { token: placed.guestToken } })).status()).toBe(200);
    // One confirmation, sent after the first answer only, however many retries.
    await expect.poll(() => confirmationsFor(placed.orderId)).toBe(1);
    expect((await place(request, data, keyed(key))).status()).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(await confirmationsFor(placed.orderId)).toBe(1);
  });

  test("a customer's retry gets the same order, even with a new session token", async ({ request }) => {
    const admin = await adminToken(request);
    const orders = await orderCount(request, admin);
    const key = randomUUID();
    const first = await place(request, customerOrder(), keyed(key, bearer(await customerToken(request))));
    expect(first.status()).toBe(201);
    const placed = await first.json();
    expect(placed).toEqual({ orderId: expect.any(String) });
    const again = await place(request, customerOrder(), keyed(key, bearer(await customerToken(request))));
    expect(again.status()).toBe(201);
    expect(again.headers()['idempotent-replayed']).toBe('true');
    expect(await again.json()).toEqual(placed);
    expect(await orderCount(request, admin)).toBe(orders + 1);
  });

  test('without the header nothing changes: two requests, two orders', async ({ request }) => {
    const token = await customerToken(request);
    const first = await place(request, customerOrder(), bearer(token));
    const second = await place(request, customerOrder(), bearer(token));
    expect([first.status(), second.status()]).toEqual([201, 201]);
    expect((await first.json()).orderId).not.toBe((await second.json()).orderId);
    expect(second.headers()['idempotent-replayed']).toBeUndefined();
  });

  test('the same key with another body: 422 idempotency_mismatch, and no order', async ({ request }) => {
    const admin = await adminToken(request);
    const headers = keyed(randomUUID(), bearer(await customerToken(request)));
    expect((await place(request, customerOrder(), headers)).status()).toBe(201);
    const orders = await orderCount(request, admin);
    const changed = await place(request, customerOrder({ items: [{ id: GEOMETRY_BOX, quantity: 2 }] }), headers);
    expect(changed.status()).toBe(422);
    const message = 'Your order details changed since the first try. Please place your order again.';
    expect(await changed.json()).toEqual({ message, errors: [message], code: 'idempotency_mismatch' });
    expect(await orderCount(request, admin)).toBe(orders);
  });

  test('a key still being worked on: 409 idempotency_in_progress, and no order', async ({ request }) => {
    const admin = await adminToken(request);
    const orders = await orderCount(request, admin);
    const key = randomUUID();
    const data = guestOrder('0300 7654111');
    await hold({ actor: guestActor('03007654111'), key, requestHash: requestHash('orders', data), scope: 'orders' });
    const response = await place(request, data, keyed(key));
    expect(response.status()).toBe(409);
    expect(await response.json()).toEqual({
      message: 'Your order is still being placed. Please wait a few seconds and try again.',
      code: 'idempotency_in_progress',
    });
    expect(await orderCount(request, admin)).toBe(orders);
  });

  test('a key that is not a UUID v4: 400', async ({ request }) => {
    for (const key of ['order-1', randomUUID().replace(/-/g, ''), '6ba7b810-9dad-11d1-80b4-00c04fd430c8']) {
      const response = await place(request, guestOrder('0300 7654333'), keyed(key));
      expect(response.status(), key).toBe(400);
      expect(await response.json()).toEqual({ message: 'The Idempotency-Key header must be a UUID (version 4).', code: 'idempotency_key_invalid' });
    }
  });

  test('a refused order keeps nothing: the same key then places the corrected one', async ({ request }) => {
    const headers = keyed(randomUUID(), bearer(await customerToken(request)));
    const refused = await place(request, customerOrder({ shippingAddress: { ...ADDRESS, phone: '12345' } }), headers);
    expect(refused.status()).toBe(422);
    expect((await place(request, customerOrder(), headers)).status()).toBe(201);
  });

  test('claims a day old go with the daily cron, which only Vercel may call', async ({ request }) => {
    const old = { key: randomUUID(), data: guestOrder('0300 7654444') };
    const fresh = { key: randomUUID(), data: guestOrder('0300 7654555') };
    await hold({ actor: guestActor('03007654444'), key: old.key, requestHash: requestHash('orders', old.data), scope: 'orders', ageHours: 25 });
    await hold({ actor: guestActor('03007654555'), key: fresh.key, requestHash: requestHash('orders', fresh.data), scope: 'orders' });

    expect((await request.get('/api/cron/idempotency-expire')).status()).toBe(401);
    expect((await request.get('/api/cron/idempotency-expire', { headers: { Authorization: 'Bearer not-the-secret-0123456789' } })).status()).toBe(401);
    const cron = await request.get('/api/cron/idempotency-expire', { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
    expect(cron.status()).toBe(200);
    expect(((await cron.json()) as { deleted: number }).deleted).toBeGreaterThanOrEqual(1);

    expect((await place(request, fresh.data, keyed(fresh.key))).status()).toBe(409);
    expect((await place(request, old.data, keyed(old.key))).status()).toBe(201);
  });

  test('a payment started twice with one key: one attempt, the same form', async ({ request }) => {
    const token = await customerToken(request);
    const placed = await place(request, customerOrder({ paymentMethod: 'payfast_card' }), bearer(token));
    expect(placed.status(), await placed.text()).toBe(201);
    const { orderId } = (await placed.json()) as { orderId: string };
    const headers = keyed(randomUUID(), bearer(token));

    const first = await request.post('/api/payments/start', { headers, data: { orderId } });
    expect(first.status(), await first.text()).toBe(200);
    const form = await first.json();
    expect(form).toMatchObject({ action: expect.any(String), reference: expect.stringMatching(new RegExp(`^BDH-${orderId}-`)) });
    const again = await request.post('/api/payments/start', { headers, data: { orderId } });
    expect(again.status()).toBe(200);
    expect(again.headers()['idempotent-replayed']).toBe('true');
    expect(again.headers()['cache-control']).toBe('no-store');
    expect(await again.json()).toEqual(form);

    const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: bearer(await adminToken(request)) })).json();
    expect(details.payment.attempts).toHaveLength(1);

    const other = await request.post('/api/payments/start', { headers, data: { orderId, method: 'easypaisa' } });
    expect(other.status()).toBe(422);
    expect(await other.json()).toMatchObject({ code: 'idempotency_mismatch' });
  });
});

test.describe('Phone required, email optional (customers)', () => {
  test('a customer order without a valid Pakistani mobile is refused with its message', async ({ request }) => {
    const token = await customerToken(request);
    const withoutPhone = { name: ADDRESS.name, email: ADDRESS.email, address: ADDRESS.address, city: ADDRESS.city };
    for (const shippingAddress of [withoutPhone, { ...ADDRESS, phone: '' }, { ...ADDRESS, phone: '12345' }, { ...ADDRESS, phone: '042 1234567' }]) {
      const response = await place(request, customerOrder({ shippingAddress }), bearer(token));
      expect(response.status(), JSON.stringify(shippingAddress)).toBe(422);
      expect(await response.json()).toEqual({ message: PHONE_MESSAGE, errors: [PHONE_MESSAGE] });
    }
    // No address at all: everything it needs.
    const none = await place(request, customerOrder({ shippingAddress: undefined }), bearer(token));
    expect(none.status()).toBe(422);
    expect(((await none.json()) as { errors: string[] }).errors).toEqual([
      'Please enter your full name.',
      PHONE_MESSAGE,
      'Please choose your city from the list.',
      'Please enter your full address: house number, street, area and a nearby landmark.',
    ]);
  });

  test('the phone is kept as 03XXXXXXXXX, and an order without an email keeps its address', async ({ request }) => {
    const token = await customerToken(request);
    const response = await place(
      request,
      customerOrder({ shippingAddress: { name: ADDRESS.name, phone: '+92 300 1234567', address: ADDRESS.address, city: ADDRESS.city } }),
      bearer(token),
    );
    expect(response.status()).toBe(201);
    const { orderId } = (await response.json()) as { orderId: string };
    const order = await (await request.get(`/api/orders/${orderId}`, { headers: bearer(token) })).json();
    expect(order.shippingAddress).toMatchObject({ name: 'Ali Customer', email: null, phone: '03001234567', address: 'House 1, Street 2, Sahiwal' });
  });

  test('the checkout asks for a valid mobile and not for an email', async ({ page, request }) => {
    await page.goto('/products/geometry-box');
    await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
    await loginCustomer(page, ACCOUNTS.ali.email, ACCOUNTS.ali.password, '/checkout');
    await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible();
    await expect(page.getByLabel('Email *')).toHaveCount(0);
    await page.getByLabel('Email (optional)').fill('');
    await page.getByLabel('Phone number *').fill('12345');
    await page.getByRole('button', { name: 'Place order' }).click();
    await expect(page.getByText(PHONE_MESSAGE)).toBeVisible();
    await expect(page).toHaveURL('/checkout');

    await page.getByLabel('Phone number *').fill('0300 1234567');
    await chooseCity(page, 'Sahiwal');
    await page.getByRole('button', { name: 'Place order' }).click();
    await expect(page).toHaveURL(/\/order-confirmation\/\d+$/);
    const orderId = page.url().split('/').pop();
    const details = await (await request.get(`/api/admin/orders/${orderId}`, { headers: bearer(await adminToken(request)) })).json();
    expect(details.shippingAddress).toMatchObject({ email: null, phone: '03001234567' });
  });
});

test.describe('Delivered is final', () => {
  test('the API refuses any change to a delivered order, and writing the same status is no change', async ({ request }) => {
    const admin = await adminToken(request);
    const read = async () => (await request.get('/api/orders/2', { headers: bearer(admin) })).json();
    const before = await read();
    expect(before.status).toBe('delivered');
    for (const data of [
      { status: 'pending' },
      { status: 'on-the-way' },
      { total: 1 },
      { payment_method: 'payfast_card' },
      { delivery_slot: 'x' },
      { delivery_charges: 0 },
    ]) {
      const response = await request.put('/api/orders/2', { headers: bearer(admin), data });
      expect(response.status(), JSON.stringify(data)).toBe(422);
      expect(await response.json()).toEqual({ errors: [DELIVERED] });
    }
    expect(await read()).toEqual(before);
    const same = await request.put('/api/orders/2', { headers: bearer(admin), data: { status: 'delivered' } });
    expect(same.status()).toBe(200);
  });

  test('an order moves along as before until it is delivered, then no further', async ({ request }) => {
    const admin = await adminToken(request);
    const placed = await place(request, customerOrder(), bearer(await customerToken(request)));
    const { orderId } = (await placed.json()) as { orderId: string };
    for (const status of ['approved', 'on-the-way', 'delivered']) {
      expect((await request.put(`/api/orders/${orderId}`, { headers: bearer(admin), data: { status } })).status(), status).toBe(200);
    }
    const back = await request.put(`/api/orders/${orderId}`, { headers: bearer(admin), data: { status: 'on-the-way' } });
    expect(back.status()).toBe(422);
    expect(await back.json()).toEqual({ errors: [DELIVERED] });
  });

  test("the admin's status select is disabled on a delivered order, on its page and in the list", async ({ page }) => {
    await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
    await page.goto('/admin/orders/2');
    const select = page.getByRole('combobox', { name: 'Status of order 2' });
    await expect(select).toHaveValue('delivered');
    await expect(select).toBeDisabled();
    await expect(page.getByText("Delivered orders can't be changed.")).toBeVisible();

    await page.goto('/admin/orders/1');
    await expect(page.getByRole('combobox', { name: 'Status of order 1' })).toBeEnabled();

    await page.goto('/admin/orders');
    await page.locator('#status-filter').selectOption('delivered');
    const statuses = page.getByRole('row').getByRole('combobox');
    await expect(statuses.first()).toHaveValue('delivered');
    await expect(statuses.first()).toBeDisabled();
    expect(await statuses.evaluateAll((elements) => elements.every((element) => (element as HTMLSelectElement).disabled))).toBe(true);
  });
});
