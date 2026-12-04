import { followCourier } from '../courier-tracking';

// The order follows its parcel (lib/server/backend/courier-tracking.ts): On the way once picked up,
// Delivered once delivered, never backwards; a returned parcel emails the shop once and leaves the order.
// Each move queues the mobile app's push (lib/server/push.ts). The database is a recording fake here; the
// alert and the push queue are stubs.

interface Call {
  table: string;
  update: Record<string, unknown>;
  filters: [string, string, unknown][];
}

const calls: Call[] = [];
let answer: { id: number }[] = [{ id: 1 }];

jest.mock('../data', () => ({
  check: (result: { data: unknown }) => result.data,
  db: () => ({
    from: (table: string) => ({
      update: (update: Record<string, unknown>) => {
        const call: Call = { table, update, filters: [] };
        calls.push(call);
        const chain = {
          eq: (column: string, value: unknown) => (call.filters.push(['eq', column, value]), chain),
          in: (column: string, value: unknown) => (call.filters.push(['in', column, value]), chain),
          is: (column: string, value: unknown) => (call.filters.push(['is', column, value]), chain),
          select: async () => ({ data: answer, error: null }),
        };
        return chain;
      },
    }),
  }),
}));

const alerts: unknown[] = [];
jest.mock('@/lib/server/courier-alert', () => ({ sendCourierAlert: async (alert: unknown) => void alerts.push(alert) }));

const pushes: [unknown, unknown][] = [];
jest.mock('@/lib/server/push', () => ({ queueOrderPush: (orderId: unknown, events: unknown) => void pushes.push([orderId, events]) }));

const tracking = (status: string, delivered = false) => ({ status, at: null, events: [], delivered });
const row = { id: 7, order_id: 42 };

beforeEach(() => {
  calls.length = 0;
  alerts.length = 0;
  pushes.length = 0;
  answer = [{ id: 42 }];
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('the order follows its parcel', () => {
  test('picked up, in transit or out for delivery: On the way, only from Pending or Approved', async () => {
    for (const status of ['Shipment Picked', 'Arrived at Station', 'Out for Delivery']) {
      calls.length = 0;
      await expect(followCourier(row, tracking(status))).resolves.toBe('on-the-way');
      expect(calls).toEqual([
        {
          table: 'orders',
          update: expect.objectContaining({ status: 'on-the-way' }),
          filters: [
            ['eq', 'id', 42],
            ['in', 'status', ['pending', 'approved']],
          ],
        },
      ]);
    }
    // The app hears "on the way" (its push goes to each phone once, however often this runs).
    expect(pushes).toEqual([
      [42, ['on_the_way']],
      [42, ['on_the_way']],
      [42, ['on_the_way']],
    ]);
  });

  test('delivered: Delivered, from any status but Delivered or Cancelled', async () => {
    await expect(followCourier(row, tracking('Consignment closed', true))).resolves.toBe('delivered');
    expect(calls[0].filters).toContainEqual(['in', 'status', ['pending', 'approved', 'on-the-way', 'on_the_way']]);
    expect(pushes).toEqual([[42, ['delivered']]]);
  });

  test('an order already past that step (or cancelled) is left alone', async () => {
    answer = [];
    await expect(followCourier(row, tracking('In Transit'))).resolves.toBeNull();
    expect(pushes).toEqual([]);
  });

  test('booked or cancelled at the courier: nothing changes', async () => {
    await expect(followCourier(row, tracking('Booked'))).resolves.toBeNull();
    await expect(followCourier(row, tracking('Cancelled'))).resolves.toBeNull();
    expect(calls).toEqual([]);
    expect(pushes).toEqual([]);
  });

  test('returned: the order keeps its status and the shop is emailed once', async () => {
    await expect(followCourier(row, tracking('Returned to Shipper'))).resolves.toBeNull();
    expect(calls).toEqual([
      {
        table: 'shipments',
        update: expect.objectContaining({ returned_alerted_at: expect.any(String) }),
        filters: [
          ['eq', 'id', 7],
          ['is', 'returned_alerted_at', null],
        ],
      },
    ]);
    expect(alerts).toEqual([{ kind: 'returned', orderId: 42, reason: 'Returned to Shipper' }]);
    answer = [];
    await followCourier(row, tracking('Returned to Shipper'));
    expect(alerts).toHaveLength(1);
    expect(pushes).toEqual([]);
  });
});
