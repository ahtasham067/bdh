import { createHmac } from 'node:crypto';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { ACCOUNTS, adminToken, ordering, resetData } from './support';

// Push notifications to the mobile app (milestone M0d; lib/server/push.ts, docs/PUSH.md), on the test
// stack: the Expo Push Service is a mock (scripts/parity/lib/mock-routes.ts, PUSH_API_BASE), never Expo.
// A device registers (POST /api/push/devices): a customer's follows their orders, a guest's the guest
// orders it proves with their guest tokens. Each order event goes to a device exactly once (placed,
// confirmed, on the way, delivered, delivery charge set), with the order's link and nothing personal; a
// receipt saying DeviceNotRegistered removes the device; DELETE unsubscribes. The control server's
// GET /push lists what the mock received, GET /push/devices the devices, POST /push/overdue makes the
// pushes sent so far old enough for their receipts.
test.describe.configure({ mode: 'serial' });
test.beforeAll(resetData);
test.afterAll(resetData);

const CONTROL_URL = process.env.E2E_CONTROL_URL ?? 'http://127.0.0.1:4012';
const CRON_SECRET = 'cron-parity-secret-0123456789abcdef'; // the test stack's fake value: gitleaks:allow
const APP_SECRET = 'whatsapp-parity-secret'; // the test stack's WhatsApp app secret (mock-routes.ts)
const GEOMETRY_BOX = 3;

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Pushed {
  to: string;
  body: string;
  data: { orderId: string; url: string };
  channelId: string | null;
  priority: string | null;
  sound: string | null;
  tag: string | null;
  threadId: string | null;
  ticketId: string;
}

interface DeviceRow {
  token: string;
  platform: string;
  userId: number | null;
  appVersion: string | null;
  orders: number[];
}

async function pushed(): Promise<Pushed[]> {
  return (await fetch(`${CONTROL_URL}/push`)).json();
}

async function devices(): Promise<DeviceRow[]> {
  return (await fetch(`${CONTROL_URL}/push/devices`)).json();
}

/** The pushes one device got for one order, once the after-answer sends settle. */
async function pushesFor(token: string, orderId: string, count: number): Promise<string[]> {
  let bodies: string[] = [];
  await expect
    .poll(async () => {
      bodies = (await pushed()).filter((push) => push.to === token && push.data.orderId === orderId).map((push) => push.body);
      return bodies.length;
    })
    .toBe(count);
  // Nothing more comes after a moment either (each event once).
  await new Promise((resolve) => setTimeout(resolve, 500));
  return (await pushed()).filter((push) => push.to === token && push.data.orderId === orderId).map((push) => push.body);
}

async function customerToken(request: APIRequestContext, account: { email: string; password: string }): Promise<string> {
  const response = await request.post('/api/auth/user-login', { data: { emailOrPhone: account.email, password: account.password } });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

async function register(request: APIRequestContext, data: Record<string, unknown>, token?: string) {
  return request.post('/api/push/devices', { data, headers: token ? bearer(token) : {} });
}

async function placeOrder(
  request: APIRequestContext,
  token: string,
  account: { email: string; phone: string; name: string },
  city = 'Sahiwal',
): Promise<string> {
  const placed = await request.post('/api/orders', {
    headers: bearer(token),
    data: {
      items: [{ id: GEOMETRY_BOX, product_id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress: { name: account.name, email: account.email, phone: account.phone, address: 'House 1, Street 2', city },
      paymentMethod: 'cod',
      deliveryType: 'delivery',
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  return String((await placed.json()).orderId);
}

async function setStatus(request: APIRequestContext, orderId: string, status: string) {
  const response = await request.put(`/api/orders/${orderId}`, { headers: bearer(await adminToken(request)), data: { status } });
  expect(response.ok(), await response.text()).toBe(true);
}

const ALI_TOKEN = 'ExponentPushToken[e2e-ali-phone-0001]';

test('registering: an Expo token and a platform; bad ones are refused with the reasons', async ({ request }) => {
  const anonymous = await register(request, { token: 'ExponentPushToken[e2e-anonymous-0001]', platform: 'android', appVersion: '1.0.0' });
  expect(anonymous.status()).toBe(200);
  expect(await anonymous.json()).toEqual({ registered: true, orders: 0 });

  const refused = await register(request, { token: 'fcm:abc', platform: 'windows', appVersion: 'latest', guestOrders: 'all' });
  expect(refused.status()).toBe(422);
  const body = await refused.json();
  expect(body.errors).toEqual([
    'The push token is not an Expo push token.',
    'The platform must be ios or android.',
    'The app version must look like 1.2.0.',
    'Send at most 20 guest orders, each with its orderId and guestToken.',
  ]);
  expect(body.message).toBe(body.errors.join(' '));

  const badSession = await register(request, { token: ALI_TOKEN, platform: 'ios' }, 'not-a-session');
  expect(badSession.status()).toBe(401);
  expect(await badSession.json()).toEqual({ error: 'Unauthorized' });
});

test("a login moves the device to that customer; a refresh keeps one row; logged out it is nobody's", async ({ request }) => {
  const sara = await customerToken(request, ACCOUNTS.sara);
  expect((await register(request, { token: ALI_TOKEN, platform: 'ios', appVersion: '1.0.0' }, sara)).status()).toBe(200);
  const ali = await customerToken(request, ACCOUNTS.ali);
  expect((await register(request, { token: ALI_TOKEN, platform: 'ios', appVersion: '1.1.0' }, ali)).status()).toBe(200);
  const rows = (await devices()).filter((device) => device.token === ALI_TOKEN);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ platform: 'ios', appVersion: '1.1.0' });
  const aliId = ((await (await request.get('/api/me', { headers: bearer(ali) })).json()) as { user: { id: number } }).user.id;
  expect(rows[0].userId).toBe(aliId);

  expect((await register(request, { token: ALI_TOKEN, platform: 'ios' })).status()).toBe(200);
  expect((await devices()).find((device) => device.token === ALI_TOKEN)?.userId).toBeNull();
  expect((await register(request, { token: ALI_TOKEN, platform: 'ios', appVersion: '1.1.0' }, ali)).status()).toBe(200);
});

test("a customer's order: placed, delivery charge set, confirmed, on the way, delivered, each once, with the order's link", async ({ request }) => {
  const ali = await customerToken(request, ACCOUNTS.ali);
  const orderId = await placeOrder(request, ali, ACCOUNTS.ali);
  const admin = bearer(await adminToken(request));

  const charge = await request.post(`/api/admin/orders/${orderId}/delivery-charge`, { headers: admin, data: { deliveryCharges: 150 } });
  expect(charge.ok(), await charge.text()).toBe(true);
  const { total } = (await charge.json()) as { total: number };
  // Staff correct it: the customer heard once already.
  expect((await request.post(`/api/admin/orders/${orderId}/delivery-charge`, { headers: admin, data: { deliveryCharges: 150 } })).ok()).toBe(true);

  await setStatus(request, orderId, 'approved');
  await setStatus(request, orderId, 'approved');
  // Back and forth: no second "confirmed".
  await setStatus(request, orderId, 'pending');
  await setStatus(request, orderId, 'approved');
  await setStatus(request, orderId, 'on-the-way');
  await setStatus(request, orderId, 'delivered');

  const formatted = (amount: number) => `₨${amount.toLocaleString('en-US')}`;
  // Each is sent after its answer, so two close together may arrive in either order.
  const bodies = await pushesFor(ALI_TOKEN, orderId, 5);
  expect(bodies).toEqual(
    expect.arrayContaining([
      expect.stringMatching(new RegExp(`^Order #${orderId} placed\\. Total ₨[\\d,]+ \\(cash on delivery\\)\\.$`)),
      `Delivery for order #${orderId} is ₨150. Total ${formatted(total)}.`,
      `Order #${orderId} is confirmed.`,
      `Order #${orderId} is on the way.`,
      `Order #${orderId} was delivered. Thank you!`,
    ]),
  );
  for (const push of (await pushed()).filter((entry) => entry.data.orderId === orderId)) {
    expect(push.data).toEqual({ orderId, url: `/orders/${orderId}` });
    // The app's "Order updates" channel, one notification per order (docs/PUSH.md).
    expect(push).toMatchObject({ channelId: 'order-updates', priority: 'high', sound: 'default', tag: `order-${orderId}`, threadId: `order-${orderId}` });
  }
});

test("staff's phone order: no 'placed' push; its later events reach the customer's device", async ({ request }) => {
  const admin = bearer(await adminToken(request));
  const placed = await request.post('/api/orders', {
    headers: admin,
    data: {
      adminCreated: true,
      items: [{ id: GEOMETRY_BOX, product_id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress: { name: ACCOUNTS.ali.name, email: ACCOUNTS.ali.email, phone: ACCOUNTS.ali.phone, address: 'House 1', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliveryType: 'delivery',
      deliverySlot: (await ordering(request)).options[0].id,
    },
  });
  expect(placed.status(), await placed.text()).toBe(201);
  const orderId = String((await placed.json()).orderId);
  await setStatus(request, orderId, 'on-the-way');
  expect(await pushesFor(ALI_TOKEN, orderId, 1)).toEqual([`Order #${orderId} is on the way.`]);
});

test('a guest order: followed only with its guest token, pushed with its confirmation link', async ({ request }) => {
  const guest = await request.post('/api/orders', {
    data: {
      guest: true,
      items: [{ id: GEOMETRY_BOX, product_id: GEOMETRY_BOX, quantity: 1 }],
      shippingAddress: { name: 'Push Guest', phone: '0300 1112223', address: 'House 9, Model Town', city: 'Sahiwal' },
      paymentMethod: 'cod',
      deliveryType: 'delivery',
    },
  });
  expect(guest.status(), await guest.text()).toBe(201);
  const { orderId, guestToken } = (await guest.json()) as { orderId: string; guestToken: string };
  const token = 'ExpoPushToken[e2e-guest-phone-0002]';

  const wrong = await register(request, { token, platform: 'android', guestOrders: [{ orderId, guestToken: 'x'.repeat(43) }] });
  expect(await wrong.json()).toEqual({ registered: true, orders: 0 });
  // A customer's order can't be followed as a guest's either.
  const right = await register(request, {
    token,
    platform: 'android',
    guestOrders: [
      { orderId, guestToken },
      { orderId: '1', guestToken },
    ],
  });
  expect(await right.json()).toEqual({ registered: true, orders: 1 });
  expect((await devices()).find((device) => device.token === token)?.orders).toEqual([Number(orderId)]);

  await setStatus(request, orderId, 'approved');
  expect(await pushesFor(token, orderId, 1)).toEqual([`Order #${orderId} is confirmed.`]);
  const push = (await pushed()).find((entry) => entry.to === token && entry.data.orderId === orderId)!;
  expect(push.data).toEqual({ orderId, url: `/order-confirmation/${orderId}` });
});

test('the courier moves the order: on the way with the tracking number at pickup, then delivered; booking alone pushes nothing', async ({ request }) => {
  const admin = bearer(await adminToken(request));
  const ali = await customerToken(request, ACCOUNTS.ali);
  const orderId = await placeOrder(request, ali, ACCOUNTS.ali, 'Lahore');
  await setStatus(request, orderId, 'approved');
  const booked = await request.post(`/api/admin/orders/${orderId}/shipment`, { headers: admin, data: { cityId: '2', weightKg: 1 } });
  expect(booked.ok(), await booked.text()).toBe(true);
  const trackingNumber = ((await booked.json()) as { shipment: { trackingNumber: string } }).shipment.trackingNumber;
  expect((await pushesFor(ALI_TOKEN, orderId, 2)).sort()).toEqual([`Order #${orderId} is confirmed.`, expect.stringContaining('placed')]);

  // Each refresh moves the mock parcel one step: picked up, in transit, out for delivery, delivered.
  for (let step = 0; step < 4; step += 1) {
    expect((await request.post(`/api/admin/orders/${orderId}/shipment/refresh`, { headers: admin })).ok()).toBe(true);
  }
  expect((await pushesFor(ALI_TOKEN, orderId, 4)).slice(2)).toEqual([
    `Order #${orderId} is on the way. Tracking number ${trackingNumber}.`,
    `Order #${orderId} was delivered. Thank you!`,
  ]);
});

test('WhatsApp Confirm approves the order and pushes "confirmed" once', async ({ request }) => {
  const sara = await customerToken(request, ACCOUNTS.sara);
  const token = 'ExponentPushToken[e2e-sara-phone-0003]';
  expect((await register(request, { token, platform: 'android' }, sara)).status()).toBe(200);
  const orderId = await placeOrder(request, sara, ACCOUNTS.sara);
  let payload = '';
  await expect
    .poll(async () => {
      const sent = (await (await fetch(`${CONTROL_URL}/whatsapp`)).json()) as {
        body: { template?: { components: { parameters: { text?: string; payload?: string }[] }[] } };
      }[];
      const message = sent.find((entry) => entry.body.template?.components[0].parameters[1].text === `#${orderId}`);
      payload = message?.body.template?.components[1].parameters[0].payload ?? '';
      return payload;
    })
    .not.toBe('');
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
              messages: [{ from: `92${ACCOUNTS.sara.phone.slice(1)}`, id: 'wamid.push', type: 'button', button: { payload, text: 'Confirm' } }],
            },
          },
        ],
      },
    ],
  });
  const signature = `sha256=${createHmac('sha256', APP_SECRET).update(body).digest('hex')}`;
  for (let tap = 0; tap < 2; tap += 1) {
    const answered = await request.post('/api/whatsapp/webhook', {
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
      data: body,
    });
    expect(answered.status()).toBe(200);
  }
  expect((await pushesFor(token, orderId, 2)).sort()).toEqual([`Order #${orderId} is confirmed.`, expect.stringContaining('placed')]);
});

test('a receipt saying DeviceNotRegistered removes the device', async ({ request }) => {
  const sara = await customerToken(request, ACCOUNTS.sara);
  const gone = 'ExponentPushToken[e2e-Unregistered-0004]';
  expect((await register(request, { token: gone, platform: 'ios' }, sara)).status()).toBe(200);
  const orderId = await placeOrder(request, sara, ACCOUNTS.sara);
  await pushesFor(gone, orderId, 1);

  // Receipts are read once a push is 15 minutes old: too early, nothing happens.
  const early = await request.get('/api/cron/push-receipts', { headers: bearer(CRON_SECRET) });
  expect(early.status()).toBe(200);
  expect((await devices()).some((device) => device.token === gone)).toBe(true);

  expect((await fetch(`${CONTROL_URL}/push/overdue`, { method: 'POST' })).ok).toBe(true);
  const due = await request.get('/api/cron/push-receipts', { headers: bearer(CRON_SECRET) });
  expect(due.status()).toBe(200);
  expect(await due.json()).toMatchObject({ removed: 1 });
  expect((await devices()).some((device) => device.token === gone)).toBe(false);
  // The other phones stay.
  expect((await devices()).some((device) => device.token === 'ExponentPushToken[e2e-sara-phone-0003]')).toBe(true);

  expect((await request.get('/api/cron/push-receipts')).status()).toBe(401);
});

test('unsubscribing: the token URL-encoded in the path; always 200', async ({ request }) => {
  const token = 'ExponentPushToken[e2e-anonymous-0001]';
  expect((await devices()).some((device) => device.token === token)).toBe(true);
  const removed = await request.delete(`/api/push/devices/${encodeURIComponent(token)}`);
  expect(removed.status()).toBe(200);
  expect((await devices()).some((device) => device.token === token)).toBe(false);
  expect((await request.delete(`/api/push/devices/${encodeURIComponent(token)}`)).status()).toBe(200);
  expect((await request.delete('/api/push/devices/not-a-token')).status()).toBe(200);
});
