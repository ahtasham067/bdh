import { createHmac } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ACCOUNTS, adminToken, capturedEmails, loginAdmin, ordering, resetData } from './support';

// The order → WhatsApp confirm → courier → tracking flow (docs/COURIER.md, "Tracking"), on the test stack:
// the mock courier (never Leopards), the WhatsApp Graph API and Resend mocked. With automatic booking on,
// the customer's Confirm on WhatsApp approves the order and books it once; the customer gets the tracking
// number on WhatsApp; /track shows where the parcel is (by its number, or the order number and phone,
// never an address); the courier sync moves the order On the way, then Delivered; a failed booking says
// so in admin, emails the shop and books on Retry; pickup and staff's phone orders are never booked by
// themselves.
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ request }) => {
  await resetData();
  const response = await request.put('/api/admin/courier/settings', {
    headers: bearer(await adminToken(request)),
    data: { autoBook: true, shipmentTypes: { express: 'overnight', economy: '', overland: '' } },
  });
  expect(response.ok(), await response.text()).toBe(true);
});
test.afterAll(resetData);

const CONTROL_URL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';
// The test stack's own values (scripts/parity/lib/mock-routes.ts, scripts/parity/lib/stack.ts).
const APP_SECRET = 'whatsapp-parity-secret';
const CRON_SECRET = 'cron-parity-secret-0123456789abcdef'; // gitleaks:allow (the test stack's)
const ALERTS_TO = 'courier-alerts@example.test';
const SARA_WA = `92${ACCOUNTS.sara.phone.slice(1)}`;
const GEOMETRY_BOX = 3;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface SentMessage {
  to: string;
  type: string;
  body: {
    template?: { name: string; components: { type: string; sub_type?: string; parameters: { text?: string; payload?: string }[] }[] };
  };
}

async function sentMessages(): Promise<SentMessage[]> {
  return (await fetch(`${CONTROL_URL}/whatsapp`)).json();
}

/** The confirmation template sent for an order (after its answer). */
async function confirmationFor(orderId: string): Promise<SentMessage> {
  let found: SentMessage | undefined;
  await expect
    .poll(async () => {
      found = (await sentMessages()).find(
        (message) => message.body.template?.name === 'order_confirmation_v2' && message.body.template.components[0].parameters[1].text === `#${orderId}`,
      );
      return Boolean(found);
    })
    .toBe(true);
  return found!;
}

/** The tracking-number messages sent for an order. */
async function trackingMessagesFor(orderId: string): Promise<SentMessage[]> {
  return (await sentMessages()).filter(
    (message) => message.body.template?.name === 'order_tracking' && message.body.template.components[0].parameters[1].text === orderId,
  );
}

/** The customer taps Confirm: the webhook call as Meta makes it, signed. */
async function tapConfirm(request: APIRequestContext, confirmation: SentMessage) {
  const payload = confirmation.body.template!.components[1].parameters[0].payload!;
  const body = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              messages: [{ from: SARA_WA, id: `wamid.${Date.now()}`, type: 'button', button: { payload, text: 'Confirm' } }],
            },
          },
        ],
      },
    ],
  });
  const signature = `sha256=${createHmac('sha256', APP_SECRET).update(body).digest('hex')}`;
  const response = await request.post('/api/whatsapp/webhook', {
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
    data: body,
  });
  expect(response.status()).toBe(200);
}

async function saraToken(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.sara.email, password: ACCOUNTS.sara.password } });
  return ((await login.json()) as { token: string }).token;
}

/** Sara's cash on delivery order (pending: it waits for her confirmation); its id. */
async function saraOrder(request: APIRequestContext, { instructions, deliveryType = 'delivery' }: { instructions?: string; deliveryType?: string } = {}) {
  const placed = await request.post('/api/orders', {
    headers: bearer(await saraToken(request)),
    data: {
      items: [{ id: GEOMETRY_BOX, product_id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress:
        deliveryType === 'pickup'
          ? { name: 'Sara Customer', email: ACCOUNTS.sara.email, phone: ACCOUNTS.sara.phone }
          : { name: 'Sara Customer', email: ACCOUNTS.sara.email, phone: ACCOUNTS.sara.phone, address: 'Flat 5, Gulberg', city: 'Lahore' },
      paymentMethod: 'cod',
      deliveryType,
      ...(instructions && { instructions }),
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  return String((await placed.json()).orderId);
}

interface CourierState {
  shipment: { status: string; trackingNumber: string | null; attempts: number; error: string | null } | null;
  trackingMessage: { status: string; trackingNumber: string | null } | null;
}

async function courierState(request: APIRequestContext, orderId: string): Promise<CourierState> {
  const response = await request.get(`/api/admin/orders/${orderId}/shipment`, { headers: bearer(await adminToken(request)) });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

async function settled(request: APIRequestContext, orderId: string, status: string) {
  await expect.poll(async () => (await courierState(request, orderId)).shipment?.status ?? 'none', { timeout: 15_000 }).toBe(status);
  return (await courierState(request, orderId)).shipment!;
}

async function orderStatus(request: APIRequestContext, orderId: string): Promise<string> {
  return (await (await request.get(`/api/admin/orders/${orderId}`, { headers: bearer(await adminToken(request)) })).json()).status;
}

const courierCard = (page: Page) => page.getByRole('region', { name: 'Courier' });

let orderId = '';
let trackingNumber = '';

test('confirmed on WhatsApp: booked once, the tracking number saved and sent on WhatsApp', async ({ page, request }) => {
  orderId = await saraOrder(request);
  // Placed, it waits for Sara's answer: nothing booked yet.
  const confirmation = await confirmationFor(orderId);
  expect((await courierState(request, orderId)).shipment).toBeNull();

  await tapConfirm(request, confirmation);
  const shipment = await settled(request, orderId, 'booked');
  trackingNumber = shipment.trackingNumber!;
  expect(trackingNumber).toMatch(/^MK\d{10}$/);
  expect(await orderStatus(request, orderId)).toBe('approved');

  // Her WhatsApp: the tracking template, the button ending with the number.
  await expect.poll(async () => (await trackingMessagesFor(orderId)).length).toBe(1);
  const [message] = await trackingMessagesFor(orderId);
  expect(message.to).toBe(SARA_WA);
  expect(message.body.template!.components[0].parameters.map((parameter) => parameter.text)).toEqual(['Sara Customer', orderId, trackingNumber]);
  expect(message.body.template!.components[1]).toMatchObject({ type: 'button', sub_type: 'url', parameters: [{ text: trackingNumber }] });

  // Confirm tapped again, the webhook sent again: nothing more is booked or sent.
  await tapConfirm(request, confirmation);
  await tapConfirm(request, confirmation);
  await page.waitForTimeout(1500);
  expect((await courierState(request, orderId)).shipment).toMatchObject({ status: 'booked', trackingNumber, attempts: 1 });
  expect(await trackingMessagesFor(orderId)).toHaveLength(1);

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  await expect(courierCard(page)).toContainText(trackingNumber);
  await expect(page.getByTestId('tracking-message')).toContainText('Tracking number on WhatsApp: sent');
  await page.goto('/admin/orders');
  await expect(page.getByTestId('courier-mark').filter({ hasText: trackingNumber }).first()).toBeVisible();
});

test('/track by the tracking number or by the order number and phone; never an address', async ({ page, request }) => {
  await page.goto(`/track?cn=${trackingNumber}`);
  const parcel = page.getByTestId('parcel');
  await expect(parcel).toContainText('Booked');
  await expect(parcel).toContainText(trackingNumber);
  await expect(parcel).toContainText('Lahore');
  await expect(page.locator('main')).not.toContainText('Flat 5');
  await expect(page.locator('main')).not.toContainText(ACCOUNTS.sara.phone);

  await page.goto('/track');
  await page.getByRole('tab', { name: 'Order number' }).click();
  await page.getByLabel('Order number').fill(orderId);
  await page.getByLabel('Phone number').fill('0300 0000000');
  await page.getByRole('button', { name: 'Track' }).click();
  await expect(page.locator('main')).toContainText("We couldn't find a parcel with those details");
  await page.getByLabel('Phone number').fill(ACCOUNTS.sara.phone);
  await page.getByRole('button', { name: 'Track' }).click();
  await expect(page.getByTestId('parcel')).toContainText(trackingNumber);

  expect((await request.post('/api/track', { data: { trackingNumber: 'NOPE12345' } })).status()).toBe(404);
  expect((await request.post('/api/track', { data: { trackingNumber: 'x' } })).status()).toBe(422);
});

test('the order follows its parcel: On the way, then Delivered (final)', async ({ page, request }) => {
  // /track asked the courier (the parcel had never been checked): the mock moved it to Picked up.
  expect(await orderStatus(request, orderId)).toBe('on-the-way');
  // Checked just now: the courier sync leaves it for 25 minutes.
  const sync = await request.get('/api/cron/courier-sync', { headers: bearer(CRON_SECRET) });
  expect(sync.status(), await sync.text()).toBe(200);
  expect((await sync.json()).synced).toBe(0);

  const headers = bearer(await adminToken(request));
  for (let step = 0; step < 3; step += 1) {
    expect((await request.post(`/api/admin/orders/${orderId}/shipment/refresh`, { headers })).ok()).toBe(true);
  }
  expect(await orderStatus(request, orderId)).toBe('delivered');

  await page.goto(`/track?cn=${trackingNumber}`);
  await expect(page.getByTestId('parcel')).toContainText('Delivered');
});

test('a failed booking: the order stays Approved, admin shows it, the shop is emailed, and Retry books it', async ({ page, request }) => {
  const failing = await saraOrder(request, { instructions: 'Gate 2 [unavailable]' });
  await tapConfirm(request, await confirmationFor(failing));
  const shipment = await settled(request, failing, 'failed');
  expect(shipment.error).toContain("couldn't be reached");
  expect(await orderStatus(request, failing)).toBe('approved');
  await expect.poll(async () => (await capturedEmails()).some((email) => email.subject === `Order #${failing}: Leopards booking failed`)).toBe(true);
  const alert = (await capturedEmails()).find((email) => email.subject === `Order #${failing}: Leopards booking failed`)!;
  expect([alert.to].flat()).toEqual([ALERTS_TO]);

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/orders');
  await expect(page.locator('main').getByText('Booking failed').first()).toBeVisible();
  await page.goto(`/admin/orders/${failing}`);
  const card = courierCard(page);
  await expect(card).toContainText('Booking failed');
  await card.getByRole('button', { name: 'Retry booking' }).click();
  await expect(card).toContainText(/CN MK\d{10}/);
  await expect.poll(async () => (await trackingMessagesFor(failing)).length).toBe(1);

  // The courier sync checks the parcel (never checked yet) and the order goes On the way.
  const sync = await request.get('/api/cron/courier-sync', { headers: bearer(CRON_SECRET) });
  expect((await sync.json()).synced).toBe(1);
  expect(await orderStatus(request, failing)).toBe('on-the-way');
});

test('pickup orders are never booked, even confirmed', async ({ page, request }) => {
  const pickup = await saraOrder(request, { deliveryType: 'pickup' });
  await tapConfirm(request, await confirmationFor(pickup));
  await expect.poll(async () => orderStatus(request, pickup)).toBe('approved');
  await page.waitForTimeout(1500);
  expect((await courierState(request, pickup)).shipment).toBeNull();
});

test("staff's phone orders wait for Book on Leopards", async ({ page, request }) => {
  const headers = bearer(await adminToken(request));
  const placed = await request.post('/api/orders', {
    headers,
    data: {
      adminCreated: true,
      items: [{ id: GEOMETRY_BOX, product_id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress: { name: 'Phone Order', email: 'phone.track@example.com', phone: '03451239877', address: 'Shop 4, Gulberg', city: 'Lahore' },
      paymentMethod: 'cod',
      deliveryType: 'delivery',
      deliverySlot: (await ordering(request)).options[0].id,
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const manual = String((await placed.json()).orderId);
  expect(await orderStatus(request, manual)).toBe('approved');
  await page.waitForTimeout(1500);
  expect((await courierState(request, manual)).shipment).toBeNull();

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${manual}`);
  const card = courierCard(page);
  await card.getByRole('button', { name: 'Book on Leopards' }).click();
  await expect(card).toContainText(/CN MK\d{10}/);
});

test('a tracking message Meta refused shows in admin; Resend WhatsApp sends it', async ({ page, request }) => {
  const refused = await saraOrder(request);
  await confirmationFor(refused);
  // The next send fails, for good (Meta's 131026: undeliverable, never tried again by itself).
  const fail = await fetch(`${CONTROL_URL}/whatsapp/fail`, { method: 'POST', body: JSON.stringify({ code: 131026, status: 400, times: 1 }) });
  expect(fail.ok).toBe(true);
  // Approved by staff this time (no WhatsApp reply goes out): booked, and its tracking message refused.
  const approved = await request.put(`/api/orders/${refused}`, { headers: bearer(await adminToken(request)), data: { status: 'approved' } });
  expect(approved.ok()).toBe(true);
  await settled(request, refused, 'booked');
  await expect.poll(async () => (await courierState(request, refused)).trackingMessage?.status ?? 'none').toBe('failed');

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${refused}`);
  await expect(page.getByTestId('tracking-message')).toContainText('not sent');
  await courierCard(page).getByRole('button', { name: 'Resend WhatsApp' }).click();
  await expect(page.getByTestId('tracking-message')).toContainText('Tracking number on WhatsApp: sent');
  expect(await trackingMessagesFor(refused)).toHaveLength(1);
});
