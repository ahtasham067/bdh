import { adminCourierJson } from '../serializers';

// The admin order list's courier column (added with order tracking): a failed booking with its reason,
// only while the order isn't booked.
type Rows = Parameters<typeof adminCourierJson>[0]['shipments'];
const order = (shipments: Rows) => ({ shipments }) as Parameters<typeof adminCourierJson>[0];
const shipment = (id: number, status: string, extra: Record<string, unknown> = {}) =>
  ({ id, provider: 'leopards', status, tracking_number: null, courier_status: null, tracking_events: [], ...extra }) as NonNullable<Rows>[number];

describe("the admin's failed-booking mark", () => {
  test('the latest try failed: its reason, and whether staff must act', () => {
    expect(adminCourierJson(order([shipment(1, 'failed', { error: 'Leopards is down', retry_at: '2026-12-02 10:00:00' })]))).toEqual({
      courierBooking: { status: 'failed', error: 'Leopards is down', needsAttention: false },
    });
    expect(adminCourierJson(order([shipment(1, 'failed', { error: 'No city', retry_at: null })]))).toMatchObject({ courierBooking: { needsAttention: true } });
  });

  test('booked (or being booked), never tried, or an older failure: nothing', () => {
    expect(adminCourierJson(order([shipment(1, 'failed'), shipment(2, 'booked', { tracking_number: 'LE1' })]))).toEqual({});
    expect(adminCourierJson(order([shipment(1, 'booking')]))).toEqual({});
    expect(adminCourierJson(order([]))).toEqual({});
    expect(adminCourierJson(order(undefined))).toEqual({});
    expect(adminCourierJson(order([shipment(2, 'cancelled'), shipment(1, 'failed')]))).toEqual({});
  });
});
