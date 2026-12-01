import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCity, CONTRACT_RATES, fitsWidth, loginAdmin, putDeliveryCharges, resetData } from './support';

// Automatic courier booking (docs/COURIER.md), against the test stack's mock courier (COURIER_PROVIDER=
// mock). With Store → Delivery charges → "Book with Leopards automatically" on, a delivery order is booked
// once it is Approved (here: staff approve it; WhatsApp confirm is e2e/order-tracking.spec.ts), never
// holding the order up: a failure is saved on its shipment and shown on
// the order page, the cron tries passing failures again, and staff Book now or Retry. Mock hooks in the
// order's instructions: "[unavailable]" (the courier down for that order's first try), "[timeout]" (booked,
// the answer lost). The city list is the tests' own (e2e/support.ts TEST_CITIES): the mock books Sahiwal
// and Lahore, and refuses Okara (a city on the list it won't take).
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const CRON_SECRET = 'cron-parity-secret-0123456789abcdef'; // gitleaks:allow (the test stack's, scripts/parity/lib/stack.ts)
const GEOMETRY_BOX = 3;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface ShipmentState {
  autoBook: boolean;
  shipment: {
    status: string;
    trackingNumber: string | null;
    auto: boolean;
    attempts: number;
    retryAt: string | null;
    needsAttention: boolean;
    error: string | null;
    shipmentType: string | null;
    city: { id: string; name: string } | null;
  } | null;
}

async function saraToken(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.sara.email, password: ACCOUNTS.sara.password } });
  expect(login.ok()).toBe(true);
  return ((await login.json()) as { token: string }).token;
}

/** Staff approve an order (the status select): an Approved delivery order is booked when the switch is on. */
async function approve(request: APIRequestContext, orderId: string) {
  const response = await request.put(`/api/orders/${orderId}`, { headers: bearer(await adminToken(request)), data: { status: 'approved' } });
  expect(response.ok(), await response.text()).toBe(true);
}

/** A cash on delivery order of Sara's, approved by staff; its id. */
async function saraOrder(
  request: APIRequestContext,
  { city = 'Lahore', instructions, deliveryType = 'delivery' }: { city?: string; instructions?: string; deliveryType?: string } = {},
) {
  const placed = await request.post('/api/orders', {
    headers: bearer(await saraToken(request)),
    data: {
      items: [{ id: GEOMETRY_BOX, product_id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress:
        deliveryType === 'pickup'
          ? { name: 'Sara Customer', email: ACCOUNTS.sara.email, phone: ACCOUNTS.sara.phone }
          : { name: 'Sara Customer', email: ACCOUNTS.sara.email, phone: ACCOUNTS.sara.phone, address: 'Flat 5, Gulberg', city },
      paymentMethod: 'cod',
      deliveryType,
      ...(instructions && { instructions }),
    },
  });
  // The order stands whatever the courier does.
  expect(placed.status(), await placed.text()).toBe(201);
  const orderId = String((await placed.json()).orderId);
  await approve(request, orderId);
  return orderId;
}

async function courierState(request: APIRequestContext, orderId: string): Promise<ShipmentState> {
  const response = await request.get(`/api/admin/orders/${orderId}/shipment`, { headers: bearer(await adminToken(request)) });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

/** Waits for the automatic booking (it runs after the order's answer) to reach `status`. */
async function settled(request: APIRequestContext, orderId: string, status: string) {
  await expect.poll(async () => (await courierState(request, orderId)).shipment?.status ?? 'none', { timeout: 15_000 }).toBe(status);
  return (await courierState(request, orderId)).shipment!;
}

async function putAutoBooking(request: APIRequestContext, autoBook: boolean, shipmentTypes = { express: 'overnight', economy: '', overland: '' }) {
  const response = await request.put('/api/admin/courier/settings', { headers: bearer(await adminToken(request)), data: { autoBook, shipmentTypes } });
  expect(response.ok(), await response.text()).toBe(true);
}

const courierCard = (page: Page) => page.getByRole('region', { name: 'Courier' });

test('off by default: a delivery order is not booked, and staff book it from its page', async ({ page, request }) => {
  const orderId = await saraOrder(request);
  await page.waitForTimeout(1500);
  const state = await courierState(request, orderId);
  expect(state).toMatchObject({ autoBook: false, shipment: null });

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  const card = courierCard(page);
  await expect(card.getByLabel('City')).toHaveValue('2');
  await expect(card.getByLabel('Service')).toHaveValue('express');
  await card.getByRole('button', { name: 'Book on Leopards' }).click();
  await expect(card).toContainText(/CN MK\d{10}/);
  await expect(card).toContainText('Express / Overnight (overnight)');
  await expect(card).not.toContainText('Booked automatically');
});

test('the admin switches it on; a checkout order is booked once approved, and its customer sees the parcel', async ({ page, browser, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/delivery-charges');
  const section = page.getByRole('region', { name: 'Leopards booking' });
  const toggle = section.getByLabel(/Book with Leopards automatically when an order is approved/);
  await expect(toggle).not.toBeChecked();
  await expect(section.getByLabel('Express / Overnight')).toHaveValue('overnight');
  await expect(section.getByLabel('Economy / Detain')).toHaveValue('');
  await toggle.check();
  await section.getByRole('button', { name: 'Save Leopards booking' }).click();
  await expect(section).toContainText('Delivery orders are now booked with the courier once they are approved');
  expect(await fitsWidth(page)).toBe(true);

  // A guest's checkout, in a fresh browser.
  const shopper = await (await browser.newContext()).newPage();
  await shopper.goto('/products/geometry-box');
  await shopper.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await shopper.goto('/checkout');
  await shopper.getByLabel('Full name *').fill('Courier Auto Guest');
  await shopper.getByLabel('Phone number *').fill('0300 7771234');
  await chooseCity(shopper, 'Lahore');
  await shopper.getByLabel('Address *').fill('House 9, Street 4, Model Town');
  await shopper.getByRole('button', { name: 'Place order' }).click();
  await expect(shopper).toHaveURL(/\/order-confirmation\/\d+#t=/);
  const orderId = shopper.url().match(/order-confirmation\/(\d+)/)![1];
  // Placed, it waits for its confirmation: not booked yet.
  await page.waitForTimeout(1000);
  expect((await courierState(request, orderId)).shipment).toBeNull();
  await approve(request, orderId);

  const shipment = await settled(request, orderId, 'booked');
  expect(shipment).toMatchObject({ auto: true, attempts: 1, shipmentType: 'overnight' });
  await page.goto(`/admin/orders/${orderId}`);
  await expect(courierCard(page)).toContainText('Booked automatically');
  await expect(courierCard(page)).toContainText(shipment.trackingNumber!);

  await shopper.reload();
  await expect(shopper.getByText('Your parcel', { exact: true })).toBeVisible();
  await expect(shopper.locator('main')).toContainText(shipment.trackingNumber!);
  await shopper.context().close();
});

test('pickup orders are never booked', async ({ page, request }) => {
  const orderId = await saraOrder(request, { deliveryType: 'pickup' });
  await page.waitForTimeout(1500);
  expect((await courierState(request, orderId)).shipment).toBeNull();
});

test('the courier down: the order is placed, its page says so, and Retry books it', async ({ page, request }) => {
  const orderId = await saraOrder(request, { instructions: 'Gate 2 [unavailable]' });
  const shipment = await settled(request, orderId, 'failed');
  expect(shipment).toMatchObject({ auto: true, attempts: 1, needsAttention: false });
  expect(shipment.retryAt).not.toBeNull();

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  const card = courierCard(page);
  await expect(card).toContainText('Booking failed');
  await expect(card).toContainText("Leopards couldn't be reached");
  await expect(card).toContainText('Tried 1 of 3 times; it is tried again automatically');
  await card.getByRole('button', { name: 'Retry booking' }).click();
  await expect(card).toContainText(/CN MK\d{10}/);
  expect((await courierState(request, orderId)).shipment).toMatchObject({ status: 'booked', attempts: 2 });
});

test('a city the courier refuses needs attention; staff choose another city and Book now', async ({ page, request }) => {
  const orderId = await saraOrder(request, { city: 'Okara' });
  const shipment = await settled(request, orderId, 'failed');
  expect(shipment).toMatchObject({ needsAttention: true, retryAt: null });
  // Booked by the city's own id (kept with the order), which the mock courier refuses.
  expect(shipment.city).toMatchObject({ id: '7', name: 'Okara' });
  expect(shipment.error).toContain('does not deliver to this city');

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  const card = courierCard(page);
  await expect(card).toContainText('Booking failed: needs attention');
  await card.getByLabel('City').selectOption({ label: 'Lahore' });
  await card.getByRole('button', { name: 'Book on Leopards' }).click();
  await expect(card).toContainText(/CN MK\d{10}/);
});

test('an answer lost to a timeout: the cron finds the booking at the courier instead of booking again', async ({ request }) => {
  const orderId = await saraOrder(request, { instructions: 'Leave with the guard [timeout]' });
  const failed = await settled(request, orderId, 'failed');
  expect(failed).toMatchObject({ attempts: 1, needsAttention: false });

  const sync = await request.get('/api/cron/courier-sync', { headers: bearer(CRON_SECRET) });
  expect(sync.status(), await sync.text()).toBe(200);
  expect((await sync.json()).bookings).toMatchObject({ booked: 1 });
  expect((await courierState(request, orderId)).shipment).toMatchObject({ status: 'booked', attempts: 2 });
});

test('two Retry clicks at once book once', async ({ request }) => {
  const orderId = await saraOrder(request, { instructions: '[unavailable]' });
  await settled(request, orderId, 'failed');
  const headers = bearer(await adminToken(request));
  const answers = await Promise.all([1, 2].map(() => request.post(`/api/admin/orders/${orderId}/shipment/retry`, { headers })));
  expect(answers.map((answer) => answer.status()).sort()).toEqual([201, 422]);
  const refused = answers.find((answer) => answer.status() === 422)!;
  expect(await refused.json()).toMatchObject({ code: 'already_booked' });
});

test("a service without the courier's name needs attention; once named, Retry books it", async ({ page, request }) => {
  // Economy made the cheapest, so the order is charged for it; its name is blank as seeded.
  await putDeliveryCharges(request, {
    rateCard: { ...CONTRACT_RATES, economy: { ...CONTRACT_RATES.economy, slabs: [{ upToGrams: 5000, local: 1, other: 1 }] } },
  });
  const orderId = await saraOrder(request);
  const shipment = await settled(request, orderId, 'failed');
  expect(shipment).toMatchObject({ needsAttention: true });
  expect(shipment.error).toContain("The courier's name for Economy / Detain isn't set");

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/delivery-charges');
  const section = page.getByRole('region', { name: 'Leopards booking' });
  await section.getByLabel('Economy / Detain').fill('detain');
  await section.getByRole('button', { name: 'Save Leopards booking' }).click();
  await expect(section).toContainText('Saved.');

  await page.goto(`/admin/orders/${orderId}`);
  const card = courierCard(page);
  await card.getByRole('button', { name: 'Retry booking' }).click();
  await expect(card).toContainText(/CN MK\d{10}/);
  await expect(card).toContainText('Economy / Detain (detain)');
});

test('the settings: only admins who may change delivery, every name checked', async ({ request }) => {
  const stock = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const stockHeaders = bearer(((await stock.json()) as { token: string }).token);
  expect((await request.get('/api/admin/courier/settings', { headers: stockHeaders })).status()).toBe(403);
  expect((await request.put('/api/admin/courier/settings', { headers: stockHeaders, data: { autoBook: false, shipmentTypes: {} } })).status()).toBe(403);
  expect((await request.get('/api/admin/courier/settings')).status()).toBe(401);

  const headers = bearer(await adminToken(request));
  const invalid = await request.put('/api/admin/courier/settings', { headers, data: { autoBook: 'yes', shipmentTypes: { express: '<b>overnight</b>' } } });
  expect(invalid.status()).toBe(422);
  expect((await invalid.json()).problems.map((problem: { path: string }) => problem.path)).toEqual(['autoBook', 'shipmentTypes.express']);

  await putAutoBooking(request, false);
  const saved = await (await request.get('/api/admin/courier/settings', { headers })).json();
  expect(saved).toMatchObject({ autoBook: false, courier: 'Leopards Courier (test)' });
  expect(saved.suggestions).toEqual(['detain', 'overland', 'overnight']);
});
