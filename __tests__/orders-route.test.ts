// POST /api/orders (app/api/orders/route.ts) after the backend placed the order: what is queued once the
// answer has gone (Next's `after`). Meta's server Purchase goes for the website's checkout orders only, never
// for the mobile app's (`X-App-Platform`, docs/plans/app-orders-no-meta.md), staff's phone orders or an
// order paid online (its Purchase waits for the payment). The WhatsApp confirmation and the app's push are
// the same for the app and the website.
import { NextRequest } from 'next/server';

const mockQueued: (() => unknown)[] = [];
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (callback: () => unknown) => void mockQueued.push(callback),
}));

const mockPurchases: unknown[] = [];
jest.mock('@/lib/server/meta-capi', () => ({
  ...jest.requireActual('@/lib/server/meta-capi'),
  // The pixel id is a build-time variable, empty in tests.
  conversionsApiEnabled: () => true,
  sendPurchaseEvent: async (orderId: unknown) => void mockPurchases.push(orderId),
}));

const mockConfirmations: unknown[] = [];
jest.mock('@/lib/server/whatsapp', () => ({
  whatsappEnabled: () => true,
  sendOrderConfirmation: async (orderId: unknown) => void mockConfirmations.push(orderId),
}));

const mockPushes: [unknown, unknown][] = [];
jest.mock('@/lib/server/push', () => ({ queueOrderPush: (orderId: unknown, events: unknown) => void mockPushes.push([orderId, events]) }));

jest.mock('@/lib/server/backend', () => ({
  backendFetch: async () => new Response(JSON.stringify({ orderId: 42, message: 'Order created successfully' }), { status: 201 }),
}));

// The counters (in the database) never refuse here; the rules and clientIp are the real ones.
jest.mock('@/lib/server/rate-limit', () => ({
  ...jest.requireActual('@/lib/server/rate-limit'),
  limitRequest: async () => null,
  isRateBlocked: async () => false,
  hitRate: async () => undefined,
}));

jest.mock('@/lib/server/idempotency', () => ({
  startIdempotent: async () => ({ answer: null, claim: null }),
  orderActor: () => null,
}));

import { POST } from '@/app/api/orders/route';

const CHECKOUT = {
  paymentMethod: 'cod',
  deliveryType: 'pickup',
  items: [{ productId: 1, quantity: 2 }],
  shippingAddress: { name: 'Ali', phone: '03001234567' },
};

async function order(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  mockQueued.length = 0;
  mockPurchases.length = 0;
  mockConfirmations.length = 0;
  mockPushes.length = 0;
  const response = await POST(
    new NextRequest('http://localhost/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0', ...headers },
      body: JSON.stringify(body),
    }),
  );
  expect(response.status).toBe(201);
  for (const callback of mockQueued) await callback();
  return { purchases: [...mockPurchases], confirmations: [...mockConfirmations], pushes: [...mockPushes] };
}

test("a website checkout order: Meta's Purchase, the WhatsApp confirmation and the push", async () => {
  expect(await order(CHECKOUT)).toEqual({ purchases: ['42'], confirmations: ['42'], pushes: [['42', ['placed']]] });
});

test.each([
  ['android', { 'X-App-Platform': 'android', 'X-App-Version': '1.0.0' }],
  ['ios', { 'X-App-Platform': 'ios', 'X-App-Version': '1.0.0' }],
  ['an empty platform', { 'X-App-Platform': '' }],
])("the app's order (%s): no Purchase, the rest the same", async (_, headers) => {
  expect(await order(CHECKOUT, headers)).toEqual({ purchases: [], confirmations: ['42'], pushes: [['42', ['placed']]] });
});

test("the app's guest order: no Purchase either", async () => {
  const guest = { ...CHECKOUT, guest: true };
  expect((await order(guest, { 'X-App-Platform': 'android' })).purchases).toEqual([]);
  expect((await order(guest)).purchases).toEqual(['42']);
});

test("staff's phone order and an order paid online: no Purchase at order time, as before", async () => {
  expect(await order({ ...CHECKOUT, adminCreated: true })).toEqual({ purchases: [], confirmations: [], pushes: [] });
  expect((await order({ ...CHECKOUT, paymentMethod: 'payfast_card' })).purchases).toEqual([]);
});
