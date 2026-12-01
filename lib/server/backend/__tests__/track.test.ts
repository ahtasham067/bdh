import { needsRefresh, type ShipmentRow } from '../courier-tracking';
import { trackAnswer } from '../controllers/track';

// The public /track answer: the step, the courier's words, the city and the dates; never a name, an
// address, a phone, an amount or the courier's notes. No database here.
jest.mock('../data', () => ({
  db: () => {
    throw new Error('no database in unit tests');
  },
  check: (result: { data: unknown }) => result.data,
}));

const row = (overrides: Partial<ShipmentRow> = {}): ShipmentRow => ({
  id: 1,
  order_id: 42,
  provider: 'leopards',
  status: 'booked',
  tracking_number: 'LE123',
  slip_url: 'https://example.com/slip',
  cod_amount: '2150.00',
  weight_grams: 1500,
  pieces: 1,
  destination_city_id: '789',
  destination_city_name: 'Lahore',
  special_instructions: 'Call Sara on 03001234567 at House 5',
  courier_status: 'Arrived at Station',
  courier_status_at: '2026-12-02 08:00:00',
  tracking_events: [
    { status: 'Booked', at: '2026-12-01T10:00:00.000Z' },
    { status: 'Arrived at Station', at: '2026-12-02T08:00:00.000Z', detail: 'Received by Sara Customer' },
  ],
  delivered: false,
  error: null,
  sync_failures: 0,
  last_synced_at: '2026-12-02 08:05:00',
  booked_at: '2026-12-01 10:00:00',
  cancelled_at: null,
  created_at: '2026-12-01 10:00:00',
  auto: true,
  attempts: 1,
  retry_at: null,
  service: 'express',
  shipment_type: 'overnight',
  ...overrides,
});

describe('the public tracking answer', () => {
  test('the step, the words, the city and the dates', () => {
    expect(trackAnswer(row())).toEqual({
      booked: true,
      trackingNumber: 'LE123',
      courier: 'Leopards Courier',
      stage: 'in_transit',
      stageLabel: 'In transit',
      status: 'Arrived at Station',
      city: 'Lahore',
      bookedAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-02T08:00:00.000Z',
      events: [
        { status: 'Booked', stage: 'booked', at: '2026-12-01T10:00:00.000Z' },
        { status: 'Arrived at Station', stage: 'in_transit', at: '2026-12-02T08:00:00.000Z' },
      ],
    });
  });

  test('nothing private: no instructions, notes, amounts, slip or ids', () => {
    const text = JSON.stringify(trackAnswer(row()));
    for (const secret of ['03001234567', 'House 5', 'Sara', '2150', 'slip', '789', 'overnight']) expect(text).not.toContain(secret);
  });

  test('a cancelled booking and a delivered parcel', () => {
    expect(trackAnswer(row({ status: 'cancelled' }))).toMatchObject({ stage: 'cancelled', status: 'Cancelled' });
    expect(trackAnswer(row({ delivered: true, courier_status: 'Delivered' }))).toMatchObject({ stage: 'delivered', stageLabel: 'Delivered' });
  });

  test('the courier is asked again only after 5 minutes, and never for a delivered or unbooked parcel', () => {
    const now = new Date('2026-12-02T08:09:00Z').getTime();
    expect(needsRefresh(row(), now)).toBe(false);
    expect(needsRefresh(row(), new Date('2026-12-02T08:10:00Z').getTime())).toBe(true);
    expect(needsRefresh(row({ last_synced_at: null }), now)).toBe(true);
    expect(needsRefresh(row({ delivered: true, last_synced_at: null }), now)).toBe(false);
    expect(needsRefresh(row({ status: 'cancelled', last_synced_at: null }), now)).toBe(false);
  });
});
