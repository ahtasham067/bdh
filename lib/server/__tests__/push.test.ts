import {
  checkPushReceipts,
  maskedPushToken,
  orderLink,
  pushConfig,
  pushDeps,
  pushMessage,
  pushText,
  sendOrderPush,
  validPushToken,
  withoutTokens,
  type PushClient,
  type PushEvent,
  type PushMessage,
  type PushOrder,
  type PushRecipient,
  type PushReceipt,
  type PushStore,
  type PushTicket,
} from '../push';

// The push sender (lib/server/push.ts, milestone M0d) with a fake Expo client and a fake database: the
// contract's texts, each event to a device once, DeviceNotRegistered removing the device (ticket or
// receipt), tokens never logged whole, and nothing at all without EXPO_ACCESS_TOKEN.

const saved = { ...process.env };
const realDeps = { ...pushDeps };

const ORDER: PushOrder = { id: 123, userId: 7, total: 1250, deliveryCharges: 150, paidOnline: false, trackingNumber: null };

interface Recorded {
  claims: Set<string>;
  tickets: { deviceId: number; event: PushEvent; status: string; ticketId: string | null; error: string | null }[];
  removed: number[];
  receipts: { id: number; status: string | null; error: string | null }[];
}

function fakeStore(
  order: PushOrder | null,
  recipients: PushRecipient[],
  due: Awaited<ReturnType<PushStore['dueReceipts']>> = [],
): PushStore & { recorded: Recorded } {
  const recorded: Recorded = { claims: new Set(), tickets: [], removed: [], receipts: [] };
  return {
    recorded,
    order: async () => order,
    recipients: async () => recipients.filter((recipient) => !recorded.removed.includes(recipient.deviceId)),
    claim: async (orderId, event, deviceIds) =>
      deviceIds.filter((deviceId) => {
        const key = `${orderId}:${deviceId}:${event}`;
        if (recorded.claims.has(key)) return false;
        recorded.claims.add(key);
        return true;
      }),
    ticket: async (_orderId, event, deviceId, result) => void recorded.tickets.push({ deviceId, event, ...result }),
    removeDevice: async (deviceId) => void recorded.removed.push(deviceId),
    dueReceipts: async () => due,
    receipt: async (id, result) => void recorded.receipts.push({ id, ...result }),
  };
}

function fakeClient(
  answer: (message: PushMessage, index: number) => PushTicket = (_, index) => ({ status: 'ok', id: `t${index}` }),
  receipts: Record<string, PushReceipt> = {},
) {
  const sent: PushMessage[] = [];
  const asked: string[][] = [];
  const client: PushClient = {
    send: async (messages) => {
      sent.push(...messages);
      return messages.map(answer);
    },
    receipts: async (ids) => {
      asked.push(ids);
      return receipts;
    },
  };
  return { client, sent, asked };
}

const ALI: PushRecipient = { deviceId: 1, token: 'ExponentPushToken[aliPhoneToken0001]', guest: false };
const TABLET: PushRecipient = { deviceId: 2, token: 'ExpoPushToken[aliTabletToken0002]', guest: false };

let logs: string[];

beforeEach(() => {
  process.env = { ...saved, EXPO_ACCESS_TOKEN: 'expo-test-token' };
  delete process.env.PUSH_API_BASE;
  delete process.env.VERCEL_ENV;
  logs = [];
  for (const level of ['info', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(' ')));
  }
});
afterEach(() => {
  process.env = { ...saved };
  Object.assign(pushDeps, realDeps);
  jest.restoreAllMocks();
});

describe('set-up', () => {
  test('on only with EXPO_ACCESS_TOKEN; PUSH_API_BASE points at a mock, never on production', () => {
    delete process.env.EXPO_ACCESS_TOKEN;
    expect(pushConfig()).toBeNull();
    process.env.EXPO_ACCESS_TOKEN = 'expo-test-token';
    expect(pushConfig()).toEqual({ accessToken: 'expo-test-token', apiBase: null });
    process.env.PUSH_API_BASE = 'http://127.0.0.1:4013/';
    expect(pushConfig()).toEqual({ accessToken: 'expo-test-token', apiBase: 'http://127.0.0.1:4013' });
    process.env.VERCEL_ENV = 'production';
    expect(pushConfig()).toBeNull();
    expect(logs.join('\n')).not.toContain('expo-test-token');
  });

  test('nothing is sent or read without it', async () => {
    delete process.env.EXPO_ACCESS_TOKEN;
    const store = fakeStore(ORDER, [ALI]);
    const { client, sent } = fakeClient();
    Object.assign(pushDeps, { store, client: async () => client });
    await expect(sendOrderPush(123, 'placed')).resolves.toEqual({ status: 'off' });
    await expect(checkPushReceipts()).resolves.toBeNull();
    expect(sent).toEqual([]);
    expect(store.recorded.claims.size).toBe(0);
  });
});

describe('tokens', () => {
  test("Expo's two token forms, nothing else", () => {
    expect(['ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]', 'ExpoPushToken[abc-DEF_123]'].every(validPushToken)).toBe(true);
    expect(
      ['', 'ExponentPushToken[]', 'ExponentPushToken[a b]', 'ExponentPushToken[abc', 'fcm:abc', `ExponentPushToken[${'a'.repeat(201)}]`, 42, null].some(
        validPushToken,
      ),
    ).toBe(false);
  });

  test('logged as their first four characters only', () => {
    expect(maskedPushToken('ExponentPushToken[abcdefghijklmnop]')).toBe('ExponentPushToken[abcd…]');
    expect(maskedPushToken('ExpoPushToken[xy]')).toBe('ExpoPushToken[xy…]');
    expect(maskedPushToken('something else')).toBe('(not a push token)');
    expect(withoutTokens('"ExponentPushToken[abcdefghijklmnop]" is not a registered push notification recipient')).toBe(
      '"ExponentPushToken[abcd…]" is not a registered push notification recipient',
    );
  });
});

describe('texts', () => {
  test('word for word from the contract, money as the site writes it', () => {
    expect(pushText('placed', ORDER)).toBe('Order #123 placed. Total ₨1,250 (cash on delivery).');
    expect(pushText('placed', { ...ORDER, paidOnline: true })).toBe('Order #123 placed. Total ₨1,250 (paid online).');
    expect(pushText('confirmed', ORDER)).toBe('Order #123 is confirmed.');
    expect(pushText('on_the_way', ORDER)).toBe('Order #123 is on the way.');
    expect(pushText('on_the_way', { ...ORDER, trackingNumber: 'LE123456789' })).toBe('Order #123 is on the way. Tracking number LE123456789.');
    expect(pushText('delivered', ORDER)).toBe('Order #123 was delivered. Thank you!');
    expect(pushText('delivery_charge_set', { ...ORDER, total: 1400 })).toBe('Delivery for order #123 is ₨150. Total ₨1,400.');
    expect(pushText('delivery_charge_set', { ...ORDER, deliveryCharges: 0, total: 1250 })).toBe('Delivery for order #123 is ₨0. Total ₨1,250.');
  });

  test("the link opens a customer's order or a guest's confirmation", () => {
    expect(orderLink(123, false)).toBe('/orders/123');
    expect(orderLink(123, true)).toBe('/order-confirmation/123');
  });

  test('shown on the order updates channel, one notification per order, no badge or title', () => {
    const message = pushMessage(ALI.token, 'Order #45 is confirmed.', 45, true);
    expect(message).toEqual({
      to: ALI.token,
      body: 'Order #45 is confirmed.',
      data: { orderId: '45', url: '/order-confirmation/45' },
      channelId: 'order-updates',
      priority: 'high',
      sound: 'default',
      tag: 'order-45',
      threadId: 'order-45',
    });
    expect(message).not.toHaveProperty('badge');
    expect(message).not.toHaveProperty('title');
  });
});

describe('sending', () => {
  test("each of the order's devices gets the event once, with the order id and link only", async () => {
    const store = fakeStore(ORDER, [ALI, TABLET]);
    const { client, sent } = fakeClient();
    Object.assign(pushDeps, { store, client: async () => client });

    await expect(sendOrderPush(123, 'confirmed')).resolves.toEqual({ status: 'sent', sent: 2, failed: 0, removed: 0 });
    const shown = { channelId: 'order-updates', priority: 'high', sound: 'default', tag: 'order-123', threadId: 'order-123' };
    expect(sent).toEqual([
      { to: ALI.token, body: 'Order #123 is confirmed.', data: { orderId: '123', url: '/orders/123' }, ...shown },
      { to: TABLET.token, body: 'Order #123 is confirmed.', data: { orderId: '123', url: '/orders/123' }, ...shown },
    ]);
    expect(store.recorded.tickets).toEqual([
      { deviceId: 1, event: 'confirmed', status: 'sent', ticketId: 't0', error: null },
      { deviceId: 2, event: 'confirmed', status: 'sent', ticketId: 't1', error: null },
    ]);

    await expect(sendOrderPush('123', 'confirmed')).resolves.toEqual({ status: 'skipped', reason: 'Sent already.' });
    expect(sent).toHaveLength(2);
    await sendOrderPush(123, 'delivered');
    expect(sent.map((message) => message.body)).toEqual([
      'Order #123 is confirmed.',
      'Order #123 is confirmed.',
      'Order #123 was delivered. Thank you!',
      'Order #123 was delivered. Thank you!',
    ]);
    expect(logs.join('\n')).not.toMatch(/aliPhoneToken0001|aliTabletToken0002/);
  });

  test("a guest's device gets the confirmation page's link", async () => {
    const guest: PushRecipient = { deviceId: 3, token: 'ExponentPushToken[guestPhone0003]', guest: true };
    const { client, sent } = fakeClient();
    Object.assign(pushDeps, { store: fakeStore({ ...ORDER, userId: null }, [guest]), client: async () => client });
    await sendOrderPush(123, 'on_the_way');
    expect(sent[0].data).toEqual({ orderId: '123', url: '/order-confirmation/123' });
  });

  test('no order, no device: nothing sent', async () => {
    const { client, sent } = fakeClient();
    Object.assign(pushDeps, { store: fakeStore(null, [ALI]), client: async () => client });
    await expect(sendOrderPush(999, 'placed')).resolves.toEqual({ status: 'skipped', reason: 'No such order.' });
    await expect(sendOrderPush('abc', 'placed')).resolves.toEqual({ status: 'skipped', reason: 'No such order.' });
    Object.assign(pushDeps, { store: fakeStore(ORDER, []) });
    await expect(sendOrderPush(123, 'placed')).resolves.toEqual({ status: 'skipped', reason: 'No device follows this order.' });
    expect(sent).toEqual([]);
  });

  test('a ticket saying DeviceNotRegistered removes the device; other refusals are recorded, tokens masked', async () => {
    const store = fakeStore(ORDER, [ALI, TABLET]);
    const { client } = fakeClient((message, index) =>
      index === 0
        ? { status: 'error', message: `"${message.to}" is not a registered push notification recipient`, details: { error: 'DeviceNotRegistered' } }
        : { status: 'error', message: `Message too big for "${message.to}"`, details: { error: 'MessageTooBig' } },
    );
    Object.assign(pushDeps, { store, client: async () => client });
    await expect(sendOrderPush(123, 'placed')).resolves.toEqual({ status: 'sent', sent: 0, failed: 2, removed: 1 });
    expect(store.recorded.removed).toEqual([1]);
    expect(store.recorded.tickets).toEqual([
      { deviceId: 2, event: 'placed', status: 'failed', ticketId: null, error: 'MessageTooBig: Message too big for "ExpoPushToken[aliT…]"' },
    ]);
    expect(logs.join('\n')).not.toMatch(/aliPhoneToken0001|aliTabletToken0002/);
  });

  test('Expo unreachable: the claimed pushes are recorded as failed, nothing thrown', async () => {
    const store = fakeStore(ORDER, [ALI]);
    Object.assign(pushDeps, {
      store,
      client: async () => ({
        send: async () => {
          throw new Error('fetch failed');
        },
        receipts: async () => ({}),
      }),
    });
    await expect(sendOrderPush(123, 'placed')).resolves.toEqual({ status: 'sent', sent: 0, failed: 1, removed: 0 });
    expect(store.recorded.tickets).toEqual([
      { deviceId: 1, event: 'placed', status: 'failed', ticketId: null, error: 'The push service refused the send: fetch failed' },
    ]);
  });

  test('a database failure is logged, never thrown', async () => {
    const store = fakeStore(ORDER, [ALI]);
    store.order = async () => {
      throw new Error('connection refused');
    };
    Object.assign(pushDeps, { store });
    await expect(sendOrderPush(123, 'placed')).resolves.toEqual({ status: 'error', error: 'connection refused' });
  });
});

describe('receipts', () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

  test('delivered, refused, or DeviceNotRegistered (the device removed); a missing one waits a day, then is closed', async () => {
    const due = [
      { id: 10, ticketId: 'ok-1', deviceId: 1, createdAt: minutesAgo(20) },
      { id: 11, ticketId: 'gone-2', deviceId: 2, createdAt: minutesAgo(20) },
      { id: 12, ticketId: 'gone-2b', deviceId: 2, createdAt: minutesAgo(20) },
      { id: 13, ticketId: 'big-3', deviceId: 3, createdAt: minutesAgo(20) },
      { id: 14, ticketId: 'later-4', deviceId: 4, createdAt: minutesAgo(30) },
      { id: 15, ticketId: 'old-5', deviceId: 5, createdAt: minutesAgo(25 * 60) },
    ];
    const store = fakeStore(ORDER, [], due);
    let asked: Date | null = null;
    const dueReceipts = store.dueReceipts;
    store.dueReceipts = async (before, limit) => ((asked = before), dueReceipts(before, limit));
    const { client, asked: ids } = fakeClient(undefined, {
      'ok-1': { status: 'ok' },
      'gone-2': {
        status: 'error',
        message: '"ExponentPushToken[gonePhone]" is not a registered push notification recipient',
        details: { error: 'DeviceNotRegistered' },
      },
      'gone-2b': { status: 'error', message: 'x', details: { error: 'DeviceNotRegistered' } },
      'big-3': { status: 'error', message: 'The message is too big', details: { error: 'MessageTooBig' } },
    });
    Object.assign(pushDeps, { store, client: async () => client });

    await expect(checkPushReceipts(now)).resolves.toEqual({ checked: 4, delivered: 1, failed: 1, removed: 1, waiting: 1 });
    expect(asked).toEqual(minutesAgo(15));
    expect(ids).toEqual([['ok-1', 'gone-2', 'gone-2b', 'big-3', 'later-4', 'old-5']]);
    expect(store.recorded.removed).toEqual([2]);
    expect(store.recorded.receipts).toEqual([
      { id: 10, status: 'delivered', error: null },
      { id: 13, status: 'failed', error: 'MessageTooBig: The message is too big' },
      { id: 15, status: null, error: 'Expo kept no receipt for this push.' },
    ]);
  });

  test('none due: Expo is not asked', async () => {
    const { client, asked } = fakeClient();
    Object.assign(pushDeps, { store: fakeStore(ORDER, []), client: async () => client });
    await expect(checkPushReceipts(now)).resolves.toEqual({ checked: 0, delivered: 0, failed: 0, removed: 0, waiting: 0 });
    expect(asked).toEqual([]);
  });
});
