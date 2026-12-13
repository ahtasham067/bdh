import { createHmac } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, adminToken, chooseCity, loginAdmin, ordering, resetData } from './support';

// WhatsApp order confirmation: after a checkout order the shop sends a WhatsApp template message with
// one Confirm button (milestone M0e; Meta's Graph API, mocked by the test stack); the customer's tap
// comes back to /api/whatsapp/webhook signed with the app secret, and Confirm turns the order Approved.
// Staff's phone orders get no message. Unsigned, forged or other people's taps change nothing, and so
// does a Cancel tap on a message sent with the older two-button template.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const CONTROL_URL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';
// The test stack's settings (scripts/parity/lib/mock-routes.ts MOCK_WHATSAPP).
const APP_SECRET = 'whatsapp-parity-secret';
const VERIFY_TOKEN = 'whatsapp-parity-verify';
const GUEST_PHONE = '0300 4567890';
const GUEST_WA = '923004567890';

interface SentMessage {
  to: string;
  type: string;
  body: { template?: { name: string; components: { type: string; parameters: { text?: string; payload?: string }[] }[] }; text?: { body: string } };
}

async function sentMessages(): Promise<SentMessage[]> {
  return (await fetch(`${CONTROL_URL}/whatsapp`)).json();
}

/** The template message sent for an order, once the app has sent it (after its answer). */
async function confirmationFor(orderId: string): Promise<SentMessage> {
  let found: SentMessage | undefined;
  await expect
    .poll(async () => {
      found = (await sentMessages()).find(
        (message) => message.type === 'template' && message.body.template?.components[0].parameters[1].text === `#${orderId}`,
      );
      return Boolean(found);
    })
    .toBe(true);
  return found!;
}

const payloadOf = (message: SentMessage, index: 1) => message.body.template!.components[index].parameters[0].payload!;

/** A payload signed the way the older two-button template's Cancel was (before milestone M0e). */
function olderCancelPayload(orderId: string): string {
  const key = createHmac('sha256', APP_SECRET).update('bdh-whatsapp-order-confirmation').digest();
  return `cancel:${orderId}:${createHmac('sha256', key).update(`cancel:${orderId}`).digest('base64url').slice(0, 22)}`;
}

/** A webhook call as Meta makes it: the customer tapped a button. */
function tapEvent(from: string, payload: string) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba',
        changes: [
          {
            field: 'messages',
            value: { messaging_product: 'whatsapp', messages: [{ from, id: 'wamid.in', type: 'button', button: { payload, text: 'Confirm' } }] },
          },
        ],
      },
    ],
  };
}

async function webhook(request: APIRequestContext, event: unknown, secret = APP_SECRET) {
  const body = JSON.stringify(event);
  const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  return request.post('/api/whatsapp/webhook', { headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, data: body });
}

async function orderDetails(request: APIRequestContext, id: string) {
  return (await request.get(`/api/admin/orders/${id}`, { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
}

let orderId = '';

test("Meta's set-up check answers only with the verify token", async ({ request }) => {
  const ok = await request.get(`/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=12345`);
  expect(ok.status()).toBe(200);
  expect(await ok.text()).toBe('12345');
  expect((await request.get('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1')).status()).toBe(403);
});

test('a guest orders; the shop asks them on WhatsApp to confirm', async ({ page, request }) => {
  await page.goto('/products/geometry-box');
  await page.locator('main').getByRole('button', { name: 'Add to Cart' }).first().click();
  await page.goto('/checkout');
  await page.getByLabel('Full name *').fill('WhatsApp Guest');
  await page.getByLabel('Phone number *').fill(GUEST_PHONE);
  await page.getByLabel('Address *').fill('House 3, Street 4, Farid Town, Sahiwal');
  await chooseCity(page, 'Sahiwal');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(/\/order-confirmation\/\d+#t=/);
  orderId = new URL(page.url()).pathname.split('/').pop()!;
  await expect(page.locator('main')).toContainText("We'll send you a WhatsApp message to confirm your order.");

  const message = await confirmationFor(orderId);
  expect(message.to).toBe(GUEST_WA);
  expect(message.body.template?.name).toBe('order_confirmation_v2');
  expect(message.body.template?.components[0].parameters.map((parameter) => parameter.text)).toEqual([
    'WhatsApp Guest',
    `#${orderId}`,
    expect.stringMatching(/^(Free|₨[\d,.]+)$/),
    expect.stringMatching(/^₨[\d,]+$/),
  ]);
  // One button, Confirm: the body, then the quick reply.
  expect(message.body.template?.components).toHaveLength(2);
  expect(payloadOf(message, 1)).toMatch(new RegExp(`^confirm:${orderId}:`));
  await expect.poll(async () => (await orderDetails(request, orderId)).whatsapp?.status).toBe('sent');
  expect((await orderDetails(request, orderId)).status).toBe('pending');
});

test('forged, unsigned and other people’s taps change nothing', async ({ request }) => {
  const message = await confirmationFor(orderId);
  const confirm = payloadOf(message, 1);
  // Not signed by Meta (another secret, or no signature at all).
  expect((await webhook(request, tapEvent(GUEST_WA, confirm), 'not-the-secret')).status()).toBe(401);
  expect((await request.post('/api/whatsapp/webhook', { data: tapEvent(GUEST_WA, confirm) })).status()).toBe(401);
  // Signed by Meta, but a payload this shop didn't make, or from another number.
  expect((await webhook(request, tapEvent(GUEST_WA, `confirm:${orderId}:AAAAAAAAAAAAAAAAAAAAAA`))).status()).toBe(200);
  expect((await webhook(request, tapEvent('923009999999', confirm))).status()).toBe(200);
  expect((await orderDetails(request, orderId)).status).toBe('pending');
});

test('Confirm on WhatsApp approves the order, once; the admin sees it', async ({ page, request }) => {
  const message = await confirmationFor(orderId);
  const before = (await sentMessages()).length;
  expect((await webhook(request, tapEvent(GUEST_WA, payloadOf(message, 1)))).status()).toBe(200);
  const details = await orderDetails(request, orderId);
  expect(details.status).toBe('approved');
  expect(details.whatsapp).toMatchObject({ status: 'confirmed', confirmedAt: expect.any(String) });
  // The customer is thanked.
  await expect
    .poll(async () => (await sentMessages()).slice(before).map((sent) => [sent.to, sent.body.text?.body]))
    .toEqual([[GUEST_WA, `Thank you! Your order #${orderId} is confirmed. We'll deliver it as planned.`]]);

  // A second tap changes nothing.
  expect((await webhook(request, tapEvent(GUEST_WA, payloadOf(message, 1)))).status()).toBe(200);
  expect((await orderDetails(request, orderId)).status).toBe('approved');

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${orderId}`);
  await expect(page.locator('main')).toContainText('Approved');
  await expect(page.locator('main')).toContainText('Confirmed by the customer');
});

test('a Cancel tap on a message sent with the older two-button template changes nothing', async ({ request }) => {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.sara.email, password: ACCOUNTS.sara.password } });
  const headers = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  const { options } = await ordering(request);
  const placed = await request.post('/api/orders', {
    headers,
    data: {
      items: [{ id: 3, product_id: 3, quantity: 1 }],
      shippingAddress: { name: 'Sara Customer', email: ACCOUNTS.sara.email, phone: ACCOUNTS.sara.phone, address: 'Flat 5, Gulberg, Lahore', city: 'Lahore' },
      paymentMethod: 'cod',
      deliverySlot: options[0].id,
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const id = String((await placed.json()).orderId);
  const message = await confirmationFor(id);
  expect(message.to).toBe('923007654321');
  await expect.poll(async () => (await orderDetails(request, id)).whatsapp?.status).toBe('sent');
  const before = (await sentMessages()).length;
  expect((await webhook(request, tapEvent('923007654321', olderCancelPayload(id)))).status()).toBe(200);
  const details = await orderDetails(request, id);
  expect(details).toMatchObject({ status: 'pending', whatsapp: { status: 'sent', confirmedAt: null } });

  // No reply to it either (staff call the orders still pending): the customer's Confirm, still possible,
  // is the only one thanked.
  expect((await webhook(request, tapEvent('923007654321', payloadOf(message, 1)))).status()).toBe(200);
  await expect
    .poll(async () => (await sentMessages()).slice(before).map((sent) => [sent.to, sent.body.text?.body]))
    .toEqual([['923007654321', `Thank you! Your order #${id} is confirmed. We'll deliver it as planned.`]]);
  expect((await orderDetails(request, id)).status).toBe('approved');
});

test("staff's phone orders get no WhatsApp message", async ({ request }) => {
  const before = (await sentMessages()).length;
  const { options } = await ordering(request);
  const placed = await request.post('/api/orders', {
    headers: { Authorization: `Bearer ${await adminToken(request)}` },
    data: {
      adminCreated: true,
      items: [{ id: 3, product_id: 3, quantity: 1 }],
      shippingAddress: { name: 'Phone Order', email: 'phone.wa@example.com', phone: '03451239876', address: 'Shop 4, Urdu Bazaar, Sahiwal', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliverySlot: options[0].id,
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const id = String((await placed.json()).orderId);
  const details = await orderDetails(request, id);
  expect(details).toMatchObject({ status: 'approved', whatsapp: null });
  // Give an after-response send time to show up, if there were one.
  await new Promise((done) => setTimeout(done, 1500));
  expect((await sentMessages()).length).toBe(before);
});

/** Sara's checkout order (her number is 923007654321 on WhatsApp); its id. */
async function saraOrder(request: APIRequestContext): Promise<string> {
  const login = await request.post('/api/auth/user-login', { data: { emailOrPhone: ACCOUNTS.sara.email, password: ACCOUNTS.sara.password } });
  const headers = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  const { options } = await ordering(request);
  const placed = await request.post('/api/orders', {
    headers,
    data: {
      items: [{ id: 3, product_id: 3, quantity: 1 }],
      shippingAddress: { name: 'Sara Customer', email: ACCOUNTS.sara.email, phone: ACCOUNTS.sara.phone, address: 'Flat 5, Gulberg, Lahore', city: 'Lahore' },
      paymentMethod: 'cod',
      deliverySlot: options[0].id,
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  return String((await placed.json()).orderId);
}

/** Meta's id of the confirmation sent for an order (the Graph mock numbers what it receives). */
async function messageIdFor(id: string): Promise<string> {
  const index = (await sentMessages()).findIndex((sent) => sent.type === 'template' && sent.body.template?.components[0].parameters[1].text === `#${id}`);
  expect(index).toBeGreaterThanOrEqual(0);
  return `wamid.mock-${index + 1}`;
}

/** Makes the Graph mock refuse the next `times` sends with Meta's error `code`. */
async function failNextSends(code: number, status: number, times = 1) {
  const response = await fetch(`${CONTROL_URL}/whatsapp/fail`, { method: 'POST', body: JSON.stringify({ code, status, times }) });
  expect(response.ok).toBe(true);
}

/** A webhook call as Meta makes it: what became of a message the shop sent. */
function statusEvent(messageId: string, status: string, errors?: unknown[]) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'waba',
        changes: [
          {
            field: 'messages',
            value: { messaging_product: 'whatsapp', statuses: [{ id: messageId, status, recipient_id: '923007654321', ...(errors && { errors }) }] },
          },
        ],
      },
    ],
  };
}

test("a refused confirmation keeps Meta's reason on the order; the admin resends it", async ({ page, request }) => {
  // The template isn't there in that language (Meta's 132001): not tried again, the reason stored.
  await failNextSends(132001, 400);
  const id = await saraOrder(request);
  await expect.poll(async () => (await orderDetails(request, id)).whatsapp?.status).toBe('failed');
  const failed = (await orderDetails(request, id)).whatsapp;
  expect(failed).toMatchObject({ status: 'failed', attempts: 1, delivery: null });
  expect(failed.error).toContain('Meta error 132001');
  expect(failed.error).toContain('does not exist in en');

  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto(`/admin/orders/${id}`);
  await expect(page.locator('main')).toContainText("Couldn't be sent: please confirm by phone");
  await expect(page.locator('main')).toContainText('Reason: Meta error 132001');
  await page.getByRole('button', { name: 'Resend confirmation' }).click();
  await expect(page.getByText('Confirmation sent on WhatsApp.')).toBeVisible();
  await expect(page.locator('main')).toContainText('Sent, waiting for the customer');
  await expect(page.locator('main')).toContainText('2 tries');
  expect((await orderDetails(request, id)).whatsapp).toMatchObject({ status: 'sent', error: null, attempts: 2, delivery: 'sent' });
  expect((await confirmationFor(id)).to).toBe('923007654321');
});

test("Meta's outages are tried again; its delivery reports reach the order", async ({ request }) => {
  // Two refusals Meta may lift (an outage): the third try goes through.
  await failNextSends(131000, 500, 2);
  const id = await saraOrder(request);
  await expect.poll(async () => (await orderDetails(request, id)).whatsapp?.status, { timeout: 15_000 }).toBe('sent');
  expect((await orderDetails(request, id)).whatsapp.attempts).toBe(3);

  const messageId = await messageIdFor(id);
  expect((await webhook(request, statusEvent(messageId, 'delivered'))).status()).toBe(200);
  expect((await orderDetails(request, id)).whatsapp.delivery).toBe('delivered');
  // Read, then a late "delivered": it only moves forward.
  expect((await webhook(request, statusEvent(messageId, 'read'))).status()).toBe(200);
  expect((await webhook(request, statusEvent(messageId, 'delivered'))).status()).toBe(200);
  expect((await orderDetails(request, id)).whatsapp.delivery).toBe('read');

  // Accepted by Meta, then not delivered (the number isn't on WhatsApp): failed, with the reason.
  const other = await saraOrder(request);
  await expect.poll(async () => (await orderDetails(request, other)).whatsapp?.status).toBe('sent');
  const failedReport = statusEvent(await messageIdFor(other), 'failed', [
    { code: 131026, title: 'Message undeliverable', error_data: { details: 'The number is not on WhatsApp' } },
  ]);
  expect((await webhook(request, failedReport)).status()).toBe(200);
  const details = (await orderDetails(request, other)).whatsapp;
  expect(details).toMatchObject({ status: 'failed', delivery: 'failed' });
  expect(details.error).toContain('131026');
});

test('a confirmation is resent only for a pending order the customer has not answered, and only by admins', async ({ request }) => {
  const admin = { Authorization: `Bearer ${await adminToken(request)}` };
  // The guest confirmed the first order: nothing to resend.
  const answered = await request.post(`/api/admin/orders/${orderId}/whatsapp`, { headers: admin });
  expect(answered.status()).toBe(422);
  expect((await answered.json()).message).toBeTruthy();
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const stock = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  expect((await request.post(`/api/admin/orders/${orderId}/whatsapp`, { headers: stock })).status()).toBe(403);
  expect((await request.post(`/api/admin/orders/${orderId}/whatsapp`)).status()).toBe(401);
  expect((await request.post('/api/admin/orders/999999/whatsapp', { headers: admin })).status()).toBe(404);
});

test('a pickup order is confirmed on WhatsApp as collected from the shop', async ({ request }) => {
  const placed = await request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: 3, quantity: 1 }],
      shippingAddress: { name: 'Pickup Guest', phone: '0300 4567811' },
      paymentMethod: 'cod',
      deliveryType: 'pickup',
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const { orderId } = await placed.json();
  const message = await confirmationFor(String(orderId));
  expect(message.body.template?.components[0].parameters.slice(0, 3).map((parameter) => parameter.text)).toEqual([
    'Pickup Guest',
    `#${orderId}`,
    'Pickup from our shop',
  ]);
});

test('admin Settings checks the WhatsApp set-up: the number and the approved template', async ({ page, request }) => {
  await loginAdmin(page, ACCOUNTS.admin.username, ACCOUNTS.admin.password);
  await page.goto('/admin/settings');
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'WhatsApp confirmations' }) });
  await expect(card).toContainText('Ready: customers get a WhatsApp message to confirm each order.');
  await expect(card).toContainText('+92 324 7888628');
  await expect(card).toContainText('APPROVED in en · 4 variables · 1 button');

  const health = await (await request.get('/api/admin/whatsapp/health', { headers: { Authorization: `Bearer ${await adminToken(request)}` } })).json();
  expect(health).toMatchObject({ configured: true, missing: [], number: { status: 'CONNECTED' }, template: { found: true, status: 'APPROVED' }, problems: [] });
  expect((await request.get('/api/admin/whatsapp/health')).status()).toBe(401);
  const login = await request.post('/api/admin/login', { data: { username: ACCOUNTS.stockManager.username, password: ACCOUNTS.stockManager.password } });
  const stock = { Authorization: `Bearer ${((await login.json()) as { token: string }).token}` };
  expect((await request.get('/api/admin/whatsapp/health', { headers: stock })).status()).toBe(403);
});
