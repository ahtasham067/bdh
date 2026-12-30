import { NO_BROWSER, whenPaid } from '../payments/paid';
import { isAppOrder } from '../payments/app';
import { conversionsApiEnabled, sendPurchaseEvent } from '../meta-capi';
import { queueOrderPush } from '../push';
import { autoBookOrder } from '../backend/courier-store';

// What follows once an order is paid online: Meta's Purchase (never for the mobile app's orders), the
// app's pushes and the courier.
const after: Array<() => unknown> = [];
jest.mock('next/server', () => ({ after: (task: () => unknown) => void after.push(task) }));
jest.mock('../payments/app', () => ({ isAppOrder: jest.fn() }));
jest.mock('../meta-capi', () => ({ conversionsApiEnabled: jest.fn(), sendPurchaseEvent: jest.fn() }));
jest.mock('../push', () => ({ queueOrderPush: jest.fn() }));
jest.mock('../backend/courier-store', () => ({ autoBookOrder: jest.fn() }));

const settle = () => Promise.allSettled(after.splice(0).map(async (task) => task()));

beforeEach(() => {
  jest.clearAllMocks();
  after.length = 0;
  jest.mocked(conversionsApiEnabled).mockReturnValue(true);
});

test("the website's order: Meta's Purchase, the pushes and the courier", async () => {
  jest.mocked(isAppOrder).mockResolvedValue(false);
  whenPaid({ outcome: 'paid', orderId: '12' }, NO_BROWSER);
  await settle();
  expect(sendPurchaseEvent).toHaveBeenCalledWith('12', NO_BROWSER);
  expect(queueOrderPush).toHaveBeenCalledWith('12', ['placed', 'confirmed']);
  expect(autoBookOrder).toHaveBeenCalledWith('12');
});

test("the mobile app's order: Meta hears nothing", async () => {
  jest.mocked(isAppOrder).mockResolvedValue(true);
  whenPaid({ outcome: 'paid', orderId: '12' }, NO_BROWSER);
  await settle();
  expect(sendPurchaseEvent).not.toHaveBeenCalled();
  expect(queueOrderPush).toHaveBeenCalledWith('12', ['placed', 'confirmed']);
  expect(autoBookOrder).toHaveBeenCalledWith('12');
});

test('an order whose origin could not be read: Meta hears nothing, the rest goes on', async () => {
  jest.mocked(isAppOrder).mockRejectedValue(new Error('no connection'));
  whenPaid({ outcome: 'paid', orderId: '12' }, NO_BROWSER);
  await settle();
  expect(sendPurchaseEvent).not.toHaveBeenCalled();
  expect(autoBookOrder).toHaveBeenCalledWith('12');
});

test('nothing for a payment that paid nothing (failed, open, or paid before)', async () => {
  for (const data of [null, {}, { outcome: 'already_paid', orderId: '12' }, { outcome: 'open', orderId: '12' }, { outcome: 'paid', orderId: null }])
    whenPaid(data, NO_BROWSER);
  await settle();
  expect(after).toHaveLength(0);
  expect(queueOrderPush).not.toHaveBeenCalled();
});
