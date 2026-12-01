import { MockCourier, mockBookingsFor } from '@/lib/server/courier/mock';
import { CourierError, type CourierCity, type CourierProvider } from '@/lib/server/courier/types';
import {
  autoBook,
  BOOKING_MESSAGES,
  matchCourierCity,
  MAX_AUTO_ATTEMPTS,
  planBooking,
  retryAutoBookings,
  retryBooking,
  runBooking,
  TEST_ORDER_NOTE,
  withTestNote,
  type BookingDeps,
  type BookingOrder,
  type BookingSettings,
  type ShipmentDraft,
  type ShipmentRecord,
  type ShipmentStore,
  type ShipmentUpdate,
} from '../courier-booking';

// Courier booking (lib/server/backend/courier-booking.ts) with the mock courier and an in-memory shipments
// table that keeps the database's one rule: one active ('booking' or 'booked') row per order.

beforeAll(() => jest.spyOn(console, 'info').mockImplementation(() => undefined));
afterAll(() => jest.restoreAllMocks());

interface Row extends ShipmentRecord {
  draft: ShipmentDraft;
  error: string | null;
  updatedAt: Date;
  shipmentType: string | null;
  bookingResponse?: Record<string, unknown>;
}

class MemoryStore implements ShipmentStore {
  rows: Row[] = [];
  private nextId = 1;
  constructor(private readonly clock: () => Date) {}

  private active(orderId: number) {
    return this.rows.some((row) => row.orderId === orderId && (row.status === 'booking' || row.status === 'booked'));
  }
  private make(draft: ShipmentDraft, status: Row['status'], error: string | null, retryAt: Date | null): Row {
    return {
      id: this.nextId++,
      orderId: draft.orderId,
      status,
      trackingNumber: null,
      auto: draft.auto,
      attempts: 1,
      retryAt,
      cityId: draft.cityId,
      weightGrams: draft.weightGrams,
      pieces: draft.pieces,
      instructions: draft.instructions,
      service: draft.service,
      shipmentType: draft.shipmentType,
      createdAt: this.clock(),
      updatedAt: this.clock(),
      draft,
      error,
    };
  }
  async history(orderId: number) {
    return this.rows.filter((row) => row.orderId === orderId).sort((a, b) => b.id - a.id);
  }
  async claimNew(draft: ShipmentDraft) {
    if (this.active(draft.orderId)) return null;
    const row = this.make(draft, 'booking', null, null);
    this.rows.push(row);
    return row.id;
  }
  async claimRetry(id: number, draft: ShipmentDraft, attempts: number) {
    const row = this.rows.find((entry) => entry.id === id);
    if (!row || row.status !== 'failed' || this.active(row.orderId)) return false;
    Object.assign(row, {
      status: 'booking',
      attempts,
      retryAt: null,
      error: null,
      draft,
      cityId: draft.cityId,
      service: draft.service,
      shipmentType: draft.shipmentType,
      updatedAt: this.clock(),
    });
    return true;
  }
  async update(id: number, fields: ShipmentUpdate) {
    const row = this.rows.find((entry) => entry.id === id)!;
    if (fields.status) row.status = fields.status;
    if (fields.trackingNumber !== undefined) row.trackingNumber = fields.trackingNumber;
    if (fields.error !== undefined) row.error = fields.error;
    if (fields.retryAt !== undefined) row.retryAt = fields.retryAt;
    if (fields.attempts !== undefined) row.attempts = fields.attempts;
    if (fields.bookingResponse !== undefined) row.bookingResponse = fields.bookingResponse;
    row.updatedAt = this.clock();
  }
  async insertFailed(draft: ShipmentDraft, error: string, retryAt: Date | null) {
    const row = this.make(draft, 'failed', error, retryAt);
    this.rows.push(row);
    return row.id;
  }
  async releaseStale(before: Date, message: string, retryAutoUnder: number, orderId?: number) {
    for (const row of this.rows) {
      if (row.status === 'booking' && row.updatedAt < before && (orderId === undefined || row.orderId === orderId)) {
        Object.assign(row, { status: 'failed', error: message, retryAt: row.auto && row.attempts < retryAutoUnder ? this.clock() : null });
      }
    }
  }
  async dueRetries(now: Date, maxAttempts: number, limit: number) {
    return this.rows.filter((row) => row.status === 'failed' && row.auto && row.retryAt && row.retryAt <= now && row.attempts < maxAttempts).slice(0, limit);
  }
}

const SETTINGS: BookingSettings = { autoBook: true, shipmentTypes: { express: 'overnight', economy: 'detain', overland: '' }, originCity: 'Sahiwal' };

let nextOrderId = 50_000 + Math.floor(Math.random() * 10_000) * 10;

function order(overrides: Partial<BookingOrder> = {}): BookingOrder {
  nextOrderId += 1;
  return {
    id: nextOrderId,
    // Approved: the state an order is booked from automatically (confirmed on WhatsApp, paid, or by staff).
    status: 'approved',
    payment_status: null,
    delivery_charge_pending: false,
    delivery_type: 'delivery',
    delivery_service: 'express',
    delivery_weight_grams: 1500,
    total: '2150.00',
    instructions: null,
    created_at: '2000-01-01 00:00:00',
    users: { name: 'Ali', email: 'ali@example.com', phone_number: '03001234567', address: null },
    shipping_addresses: [{ id: 1, name: 'Sara Customer', email: 'sara@example.com', phone: '03001234567', address: 'Flat 5, Gulberg', city: 'Lahore' }],
    ...overrides,
  };
}

function setup(
  options: { provider?: CourierProvider | null; settings?: Partial<BookingSettings>; orders?: BookingOrder[]; cities?: () => Promise<CourierCity[]> } = {},
) {
  let now = new Date('2026-11-28T10:00:00Z');
  const store = new MemoryStore(() => now);
  const provider = options.provider === undefined ? new MockCourier() : options.provider;
  const orders = new Map((options.orders ?? []).map((entry) => [entry.id, entry]));
  const deps: BookingDeps = {
    provider,
    now: () => now,
    settings: async () => ({ ...SETTINGS, ...options.settings }),
    cities: options.cities ?? (async (courier) => courier.cities()),
    order: async (id) => orders.get(id) ?? null,
    shipments: store,
  };
  return { deps, store, tick: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

const context = async (provider = new MockCourier()) => ({
  settings: SETTINGS,
  cities: await provider.cities(),
  provider: provider.name,
  auto: true,
  adminId: null,
});

describe('the booking sent for an order', () => {
  test("the order's customer, city, weight, cash, reference and service; the shop as the sender", async () => {
    const plan = planBooking(order({ instructions: 'Ring twice' }), await context());
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.request).toEqual({
      reference: `BDH-${nextOrderId}`,
      consignee: { name: 'Sara Customer', phone: '03001234567', address: 'Flat 5, Gulberg, Lahore', email: 'sara@example.com' },
      shipper: { name: 'Bharawan Di Hatti', phone: '03247888628', email: expect.stringContaining('@'), address: expect.stringContaining('Urdu Bazar') },
      originCityId: '1',
      cityId: '2',
      weightGrams: 1500,
      pieces: 1,
      codAmount: 2150,
      instructions: 'Ring twice',
      shipmentType: 'overnight',
    });
  });

  test('no instructions: the reference (the courier requires some); paid online: nothing to collect', async () => {
    const plan = planBooking(order({ payment_status: 'paid' }), await context());
    expect(plan.ok && plan.request.instructions).toBe(`Order BDH-${nextOrderId}`);
    expect(plan.ok && plan.request.codAmount).toBe(0);
  });

  test("the service's name from the admin's mapping; blank or not offered there: needs attention, never guessed", async () => {
    const economy = planBooking(order({ delivery_service: 'economy' }), await context());
    expect(economy.ok && economy.request.shipmentType).toBe('detain');
    const overland = planBooking(order({ delivery_service: 'overland' }), await context());
    expect(overland).toMatchObject({ ok: false, kind: 'needs_attention', problem: BOOKING_MESSAGES.noShipmentType('Overland / Logistic') });
    const multan = planBooking(
      order({ delivery_service: 'economy', shipping_addresses: [{ id: 1, name: 'A', email: null, phone: '03001234567', address: 'House 1', city: 'Multan' }] }),
      await context(),
    );
    expect(multan).toMatchObject({ ok: false, problem: BOOKING_MESSAGES.typeNotOffered('detain', 'Multan') });
  });

  test("an order from before courier services: the courier's default type", async () => {
    const plan = planBooking(order({ delivery_service: null }), await context());
    expect(plan.ok && plan.request.shipmentType).toBeNull();
  });

  test("a city the courier doesn't list needs attention; the city staff choose is used", async () => {
    const okara = order({ shipping_addresses: [{ id: 1, name: 'A', email: null, phone: '03001234567', address: 'House 1', city: 'Okara' }] });
    expect(planBooking(okara, await context())).toMatchObject({
      ok: false,
      kind: 'needs_attention',
      code: 'invalid_city',
      problem: BOOKING_MESSAGES.noCity('Okara'),
    });
    const chosen = planBooking(okara, await context(), { cityId: '2' });
    expect(chosen.ok && chosen.request.cityId).toBe('2');
    expect(planBooking(okara, await context(), { cityId: '77' })).toMatchObject({ ok: false, code: 'invalid_city' });
  });

  test('the city the customer chose is booked by its Leopards id while Leopards still delivers there; else by name, else staff', async () => {
    const cities: CourierCity[] = [
      { id: '1', name: 'Sahiwal', allowAsOrigin: true, allowAsDestination: true },
      { id: '2', name: 'Lahore', allowAsDestination: true },
      { id: '3', name: 'Karachi', allowAsDestination: true },
      { id: '5', name: 'Lahore Cantt', allowAsDestination: false },
    ];
    const ctx = { ...(await context()), cities };
    // The chosen id wins over the address's name (Leopards' own city).
    const byId = planBooking(order({ delivery_city_id: '3' }), ctx);
    expect(byId.ok && byId.request.cityId).toBe('3');
    // Gone from Leopards' list, or no longer a delivery city: the one city of the address's name.
    for (const gone of ['404', '5']) {
      const byName = planBooking(order({ delivery_city_id: gone }), ctx);
      expect(byName.ok && byName.request.cityId).toBe('2');
    }
    // Neither: staff choose (never a guess).
    const nowhere = order({
      delivery_city_id: '404',
      shipping_addresses: [{ id: 1, name: 'A', email: null, phone: '03001234567', address: 'House 1', city: 'Quetta' }],
    });
    expect(planBooking(nowhere, ctx)).toMatchObject({ ok: false, kind: 'needs_attention', code: 'invalid_city' });
  });

  test('outside the production site a Leopards booking is marked a test parcel, once, within 250 characters', async () => {
    const test = { ...(await context()), testBooking: true };
    const ring = planBooking(order({ instructions: 'Ring twice' }), test);
    expect(ring.ok && ring.request.instructions).toBe(`${TEST_ORDER_NOTE} | Ring twice`);
    expect(ring.ok && ring.draft.instructions).toBe(`${TEST_ORDER_NOTE} | Ring twice`);
    const plain = order();
    const none = planBooking(plain, test);
    expect(none.ok && none.request.instructions).toBe(`${TEST_ORDER_NOTE} | Order BDH-${plain.id}`);
    // A retry keeps one note; a long note is cut to the courier's 250 characters.
    expect(withTestNote(withTestNote('Ring twice'))).toBe(`${TEST_ORDER_NOTE} | Ring twice`);
    expect(withTestNote('x'.repeat(400))).toHaveLength(250);
    // The production site never adds it.
    const live = planBooking(order({ instructions: 'Ring twice' }), await context());
    expect(live.ok && live.request.instructions).toBe('Ring twice');
  });

  test('pickup, delivered, cancelled and unpaid online orders are not booked', async () => {
    for (const blocked of [
      order({ delivery_type: 'pickup' }),
      order({ status: 'delivered' }),
      order({ status: 'cancelled' }),
      order({ payment_status: 'pending_payment' }),
    ]) {
      expect(planBooking(blocked, await context())).toMatchObject({ ok: false, kind: 'not_bookable' });
    }
  });

  test('cities match by name or our aliases, case and dots aside, exactly one; the flags count', () => {
    const cities: CourierCity[] = [
      { id: '10', name: 'D.G. KHAN', allowAsDestination: true },
      { id: '11', name: 'Lahore', allowAsDestination: true },
      { id: '12', name: 'lahore', allowAsDestination: true },
      { id: '13', name: 'Sahiwal', allowAsOrigin: false, allowAsDestination: true },
      { id: '14', name: 'Okara', allowAsDestination: false },
    ];
    expect(matchCourierCity('Dera Ghazi Khan', cities, 'destination')?.id).toBe('10');
    expect(matchCourierCity('Lahore', cities, 'destination')).toBeNull();
    expect(matchCourierCity('Sahiwal', cities, 'origin')).toBeNull();
    expect(matchCourierCity('Sahiwal', cities, 'destination')?.id).toBe('13');
    expect(matchCourierCity('Okara', cities, 'destination')).toBeNull();
    expect(matchCourierCity('', cities, 'destination')).toBeNull();
  });
});

describe('automatic booking', () => {
  test('only an Approved order: one still waiting for its confirmation is left alone', async () => {
    const waiting = order({ status: 'pending' });
    const { deps, store } = setup({ orders: [waiting] });
    await expect(autoBook(deps, waiting.id)).resolves.toBe('skipped');
    expect(store.rows).toHaveLength(0);
  });

  test("the courier's answer is kept, the customer is told (once), and a failure alerts the shop", async () => {
    const placed = order();
    const booked: number[] = [];
    const alerts: [number, string][] = [];
    const { deps, store } = setup({ orders: [placed] });
    deps.onBooked = async (id) => void booked.push(id);
    deps.onAutoFailed = async (id, reason) => void alerts.push([id, reason]);
    await expect(autoBook(deps, placed.id)).resolves.toBe('booked');
    expect(store.rows[0].bookingResponse).toMatchObject({ status: 1, track_number: store.rows[0].trackingNumber });
    expect(booked).toEqual([placed.id]);
    expect(alerts).toEqual([]);

    const down = order({ instructions: 'Leave at the gate [unavailable]' });
    const failing = setup({ orders: [down] });
    failing.deps.onBooked = async (id) => void booked.push(id);
    failing.deps.onAutoFailed = async (id, reason) => void alerts.push([id, reason]);
    await expect(autoBook(failing.deps, down.id)).resolves.toBe('failed');
    expect(alerts).toEqual([[down.id, expect.stringContaining("couldn't be reached")]]);
    expect(booked).toEqual([placed.id]);
  });

  test('a hook that throws never undoes the booking', async () => {
    const placed = order();
    const { deps, store } = setup({ orders: [placed] });
    deps.onBooked = async () => {
      throw new Error('WhatsApp down');
    };
    await expect(autoBook(deps, placed.id)).resolves.toBe('booked');
    expect(store.rows[0].status).toBe('booked');
  });

  test('a delivery order is booked once, with its number saved', async () => {
    const placed = order();
    const { deps, store } = setup({ orders: [placed] });
    await expect(autoBook(deps, placed.id)).resolves.toBe('booked');
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ status: 'booked', auto: true, attempts: 1, service: 'express', shipmentType: 'overnight' });
    expect(mockBookingsFor(`BDH-${placed.id}`)).toEqual([store.rows[0].trackingNumber]);
    // Run again (a second hook, a payment notice twice): nothing more.
    await expect(autoBook(deps, placed.id)).resolves.toBe('skipped');
    expect(mockBookingsFor(`BDH-${placed.id}`)).toHaveLength(1);
  });

  test('switched off, no courier, a pickup, an unknown order: nothing', async () => {
    const placed = order();
    expect(await autoBook(setup({ orders: [placed], settings: { autoBook: false } }).deps, placed.id)).toBe('off');
    expect(await autoBook(setup({ orders: [placed], provider: null }).deps, placed.id)).toBe('off');
    const pickup = order({ delivery_type: 'pickup' });
    const pickupRun = setup({ orders: [pickup] });
    expect(await autoBook(pickupRun.deps, pickup.id)).toBe('skipped');
    expect(pickupRun.store.rows).toHaveLength(0);
    expect(await autoBook(setup().deps, 999_999)).toBe('missing');
  });

  test('a city the courier lacks: kept as needs attention, never retried by the cron', async () => {
    const placed = order({ shipping_addresses: [{ id: 1, name: 'A', email: null, phone: '03001234567', address: 'House 1', city: 'Okara' }] });
    const { deps, store } = setup({ orders: [placed] });
    await expect(autoBook(deps, placed.id)).resolves.toBe('needs_attention');
    expect(store.rows[0]).toMatchObject({ status: 'failed', retryAt: null, cityId: null, error: BOOKING_MESSAGES.noCity('Okara') });
    expect(await retryAutoBookings(deps)).toEqual({ retried: 0, booked: 0, failed: 0 });
  });

  test('a failure never throws: the courier down is saved, and the cron books it on its next run', async () => {
    const placed = order({ instructions: 'Gate 2 [unavailable]' });
    const { deps, store, tick } = setup({ orders: [placed] });
    await expect(autoBook(deps, placed.id)).resolves.toBe('failed');
    expect(store.rows[0]).toMatchObject({ status: 'failed', attempts: 1 });
    expect(store.rows[0].retryAt).not.toBeNull();
    tick(24 * 3600 * 1000);
    expect(await retryAutoBookings(deps)).toEqual({ retried: 1, booked: 1, failed: 0 });
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ status: 'booked', attempts: 2 });
  });

  test('even an unexpected error (the database down) is caught', async () => {
    const placed = order();
    const { deps } = setup({ orders: [placed] });
    deps.shipments.history = async () => {
      throw new Error('connection refused');
    };
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(autoBook(deps, placed.id)).resolves.toBe('error');
    expect(warn.mock.calls.join(' ')).not.toContain('Sara');
    warn.mockRestore();
  });

  test('an answer lost to a timeout: the retry finds the booking under the reference, no second booking', async () => {
    const placed = order({ instructions: 'Leave at shop [timeout]' });
    const { deps, store, tick } = setup({ orders: [placed] });
    await expect(autoBook(deps, placed.id)).resolves.toBe('failed');
    const held = mockBookingsFor(`BDH-${placed.id}`);
    expect(held).toHaveLength(1);
    tick(60_000);
    expect(await retryAutoBookings(deps)).toMatchObject({ booked: 1 });
    expect(mockBookingsFor(`BDH-${placed.id}`)).toEqual(held);
    expect(store.rows[0]).toMatchObject({ status: 'booked', trackingNumber: held[0], attempts: 2 });
  });

  test('the cron gives up after 3 tries in all: then it needs attention', async () => {
    const down: CourierProvider = Object.assign(new MockCourier(), {
      book: async () => {
        throw new CourierError('unavailable', "Leopards couldn't be reached or gave an answer the site couldn't read.");
      },
    });
    const placed = order();
    const { deps, store, tick } = setup({ orders: [placed], provider: down });
    await autoBook(deps, placed.id);
    for (let run = 0; run < 5; run += 1) {
      tick(24 * 3600 * 1000);
      await retryAutoBookings(deps);
    }
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ status: 'failed', attempts: MAX_AUTO_ATTEMPTS, retryAt: null });
  });

  test('staff booked the order meanwhile: the old failed try is never due again', async () => {
    const placed = order({ instructions: '[unavailable]' });
    const { deps, store, tick } = setup({ orders: [placed] });
    await autoBook(deps, placed.id);
    const plan = planBooking(placed, await context());
    if (!plan.ok) throw new Error(plan.problem);
    await expect(runBooking(deps, plan)).resolves.toMatchObject({ outcome: 'booked' });
    tick(24 * 3600 * 1000);
    expect(await retryAutoBookings(deps)).toEqual({ retried: 1, booked: 0, failed: 0 });
    expect(store.rows[0].retryAt).toBeNull();
    expect(await retryAutoBookings(deps)).toEqual({ retried: 0, booked: 0, failed: 0 });
    expect(mockBookingsFor(`BDH-${placed.id}`)).toHaveLength(1);
  });

  test('the switch turned off stops the retries', async () => {
    const placed = order({ instructions: '[unavailable]' });
    const on = setup({ orders: [placed] });
    await autoBook(on.deps, placed.id);
    on.deps.settings = async () => ({ ...SETTINGS, autoBook: false });
    on.tick(24 * 3600 * 1000);
    expect(await retryAutoBookings(on.deps)).toEqual({ retried: 0, booked: 0, failed: 0 });
  });
});

describe('no double booking', () => {
  test('two bookings at once (a double click, the automatic one and staff): one books, the other is told', async () => {
    const placed = order();
    const { deps, store } = setup({ orders: [placed] });
    const plan = planBooking(placed, await context());
    if (!plan.ok) throw new Error(plan.problem);
    const results = await Promise.all([runBooking(deps, plan), runBooking(deps, plan), autoBook(deps, placed.id)]);
    expect(results.filter((result) => typeof result === 'object' && result.outcome === 'booked')).toHaveLength(1);
    expect(mockBookingsFor(`BDH-${placed.id}`)).toHaveLength(1);
    expect(store.rows.filter((row) => row.status === 'booked')).toHaveLength(1);
  });

  test("the courier's duplicate answer adopts its booking", async () => {
    const placed = order();
    const first = setup({ orders: [placed] });
    const plan = planBooking(placed, await context());
    if (!plan.ok) throw new Error(plan.problem);
    await runBooking(first.deps, plan);
    const held = first.store.rows[0].trackingNumber;
    // The shop has no row for it (say, a restored database) and books again: the courier says duplicate.
    const restored = setup({ orders: [placed] });
    const duplicate = planBooking({ ...placed, instructions: '[duplicate]' }, await context());
    if (!duplicate.ok) throw new Error(duplicate.problem);
    await expect(runBooking(restored.deps, duplicate)).resolves.toMatchObject({ outcome: 'adopted', trackingNumber: held });
    expect(mockBookingsFor(`BDH-${placed.id}`)).toEqual([held]);
  });

  test('a booking made before the order was placed (an order id used again) is never adopted', async () => {
    const placed = order();
    const first = setup({ orders: [placed] });
    const plan = planBooking(placed, await context());
    if (!plan.ok) throw new Error(plan.problem);
    await runBooking(first.deps, plan);
    const old = first.store.rows[0].trackingNumber;
    // The same id, placed later (a restored database): its earlier try failed, so the courier is asked first.
    const reused = { ...placed, created_at: new Date(Date.now() + 60_000).toISOString() };
    const later = setup({ orders: [reused] });
    const again = planBooking(reused, await context());
    if (!again.ok) throw new Error(again.problem);
    await later.store.insertFailed(again.draft, 'earlier try', null);
    const result = await runBooking(later.deps, again, later.store.rows[0]);
    expect(result).toMatchObject({ outcome: 'booked' });
    expect(result.outcome === 'booked' && result.trackingNumber).not.toBe(old);
  });

  test("a booking cancelled here is not adopted again: staff's new booking books anew", async () => {
    const placed = order();
    const { deps, store } = setup({ orders: [placed] });
    const plan = planBooking(placed, await context());
    if (!plan.ok) throw new Error(plan.problem);
    await runBooking(deps, plan);
    const first = store.rows[0].trackingNumber!;
    await deps.provider!.cancel(first);
    store.rows[0].status = 'cancelled';
    const again = await runBooking(deps, plan);
    expect(again).toMatchObject({ outcome: 'booked' });
    expect(again.outcome === 'booked' && again.trackingNumber).not.toBe(first);
  });
});

describe("staff's Retry", () => {
  test("after a fix to the mapping, the needs-attention booking is retried with the order's values", async () => {
    const placed = order({ delivery_service: 'overland' });
    const { deps, store } = setup({ orders: [placed] });
    await expect(autoBook(deps, placed.id)).resolves.toBe('needs_attention');
    await expect(retryBooking(deps, placed.id, { byCron: false })).resolves.toMatchObject({ outcome: 'needs_attention' });
    deps.settings = async () => ({ ...SETTINGS, shipmentTypes: { ...SETTINGS.shipmentTypes, overland: 'overland' } });
    await expect(retryBooking(deps, placed.id, { byCron: false, adminId: 7 })).resolves.toMatchObject({ outcome: 'booked' });
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ status: 'booked', shipmentType: 'overland', attempts: 2 });
  });

  test('nothing to retry, or already booked', async () => {
    const placed = order();
    const { deps } = setup({ orders: [placed] });
    await expect(retryBooking(deps, placed.id, { byCron: false })).resolves.toEqual({ outcome: 'nothing' });
    await autoBook(deps, placed.id);
    await expect(retryBooking(deps, placed.id, { byCron: false })).resolves.toEqual({ outcome: 'busy' });
  });

  test('an unfinished booking (the server stopped mid-call) is released after 5 minutes and retried safely', async () => {
    const placed = order();
    const { deps, store, tick } = setup({ orders: [placed] });
    const plan = planBooking(placed, await context());
    if (!plan.ok) throw new Error(plan.problem);
    await store.claimNew(plan.draft);
    await expect(retryBooking(deps, placed.id, { byCron: false })).resolves.toEqual({ outcome: 'busy' });
    tick(6 * 60_000);
    await expect(retryBooking(deps, placed.id, { byCron: false })).resolves.toMatchObject({ outcome: 'booked' });
    expect(mockBookingsFor(`BDH-${placed.id}`)).toHaveLength(1);
  });
});
