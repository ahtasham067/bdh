import 'server-only';
import { courierProvider, type CourierCity, type CourierProvider } from '@/lib/server/courier';
import { courierService, type CourierServiceCode } from '@/lib/courier-rate-card';
import {
  autoBook,
  type AutoOutcome,
  type BookingDeps,
  type BookingOrder,
  type ShipmentDraft,
  type ShipmentRecord,
  type ShipmentStore,
  type ShipmentUpdate,
} from './courier-booking';
import { check, db } from './data';
import { courierBookingSettings } from './settings';

// The database side of courier booking (lib/server/backend/courier-booking.ts): the shipments table, the
// courier's cached city list, the order as a booking needs it, and the settings. Timestamps are UTC in
// `timestamp without time zone`, as everywhere.

const utc = (date: Date) => date.toISOString().replace('Z', '');
const fromUtc = (value: string | null) => (value ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`) : null);

export const BOOKING_ORDER_COLUMNS =
  'id, status, payment_status, delivery_charge_pending, delivery_type, delivery_service, delivery_weight_grams, total, instructions, created_at, users(name, email, phone_number, address, disabled_at), shipping_addresses(id, name, email, phone, address, city)';

export async function loadBookingOrder(id: number): Promise<BookingOrder | null> {
  const rows = check(await db().from('orders').select(BOOKING_ORDER_COLUMNS).eq('id', id).limit(1)) as unknown as BookingOrder[];
  return rows[0] ?? null;
}

interface CityRow {
  city_id: string;
  name: string;
  allow_as_origin: boolean | null;
  allow_as_destination: boolean | null;
  shipment_types: string[] | null;
  updated_at: string;
}

const CITY_LIST_DAYS = 7;

/** The courier's cities, cached for a week in courier_cities (the list rarely changes). */
export async function courierCityList(provider: CourierProvider): Promise<CourierCity[]> {
  const cached = check(
    await db()
      .from('courier_cities')
      .select('city_id, name, allow_as_origin, allow_as_destination, shipment_types, updated_at')
      .eq('provider', provider.name)
      .order('name'),
  ) as CityRow[];
  const newest = cached.reduce((max, row) => Math.max(max, fromUtc(row.updated_at)!.getTime()), 0);
  if (cached.length > 0 && Date.now() - newest < CITY_LIST_DAYS * 24 * 3600 * 1000) {
    return cached.map((row) => ({
      id: row.city_id,
      name: row.name,
      allowAsOrigin: row.allow_as_origin,
      allowAsDestination: row.allow_as_destination,
      shipmentTypes: row.shipment_types,
    }));
  }
  // One row per id (an upsert can't touch a row twice).
  const cities = [...new Map((await provider.cities()).map((city) => [city.id, city])).values()];
  if (cities.length > 0) {
    const now = utc(new Date());
    check(
      await db()
        .from('courier_cities')
        .upsert(
          cities.map((city) => ({
            provider: provider.name,
            city_id: city.id,
            name: city.name.slice(0, 100),
            allow_as_origin: city.allowAsOrigin ?? null,
            allow_as_destination: city.allowAsDestination ?? null,
            shipment_types: city.shipmentTypes ?? null,
            updated_at: now,
          })),
        ),
    );
    // Cities the courier no longer lists go (a booking's own city name is kept on its shipment).
    check(await db().from('courier_cities').delete().eq('provider', provider.name).lt('updated_at', now));
  }
  return [...cities].sort((a, b) => a.name.localeCompare(b.name));
}

interface ShipmentDbRow {
  id: number;
  order_id: number;
  status: ShipmentRecord['status'];
  tracking_number: string | null;
  auto: boolean;
  attempts: number;
  retry_at: string | null;
  destination_city_id: string | null;
  weight_grams: number;
  pieces: number;
  special_instructions: string | null;
  service: string | null;
  created_at: string;
}

const record = (row: ShipmentDbRow): ShipmentRecord => ({
  id: row.id,
  orderId: row.order_id,
  status: row.status,
  trackingNumber: row.tracking_number,
  auto: row.auto,
  attempts: row.attempts,
  retryAt: fromUtc(row.retry_at),
  cityId: row.destination_city_id,
  weightGrams: row.weight_grams,
  pieces: row.pieces,
  instructions: row.special_instructions,
  service: (courierService(row.service)?.code ?? null) as CourierServiceCode | null,
  createdAt: fromUtc(row.created_at)!,
});

const draftColumns = (draft: ShipmentDraft) => ({
  order_id: draft.orderId,
  provider: draft.provider,
  auto: draft.auto,
  booked_by: draft.adminId,
  cod_amount: draft.codAmount.toFixed(2),
  weight_grams: draft.weightGrams,
  pieces: draft.pieces,
  destination_city_id: draft.cityId,
  destination_city_name: draft.cityName,
  special_instructions: draft.instructions,
  service: draft.service,
  shipment_type: draft.shipmentType,
});

function updateColumns(fields: ShipmentUpdate): Record<string, unknown> {
  const columns: Record<string, unknown> = { updated_at: utc(new Date()) };
  if (fields.status !== undefined) columns.status = fields.status;
  if (fields.trackingNumber !== undefined) columns.tracking_number = fields.trackingNumber;
  if (fields.slipUrl !== undefined) columns.slip_url = fields.slipUrl;
  if (fields.courierStatus !== undefined) columns.courier_status = fields.courierStatus;
  if (fields.courierStatusAt !== undefined) columns.courier_status_at = utc(fields.courierStatusAt);
  if (fields.events !== undefined) columns.tracking_events = fields.events;
  if (fields.bookedAt !== undefined) columns.booked_at = utc(fields.bookedAt);
  if (fields.error !== undefined) columns.error = fields.error;
  if (fields.retryAt !== undefined) columns.retry_at = fields.retryAt ? utc(fields.retryAt) : null;
  if (fields.attempts !== undefined) columns.attempts = fields.attempts;
  return columns;
}

export const shipmentStore: ShipmentStore = {
  async history(orderId) {
    const rows = check(await db().from('shipments').select('*').eq('order_id', orderId).order('id', { ascending: false }).limit(20)) as ShipmentDbRow[];
    return rows.map(record);
  },

  async claimNew(draft) {
    const claimed = await db()
      .from('shipments')
      .insert({ ...draftColumns(draft), status: 'booking', attempts: 1 })
      .select('id')
      .single();
    if (claimed.error) {
      // The partial unique index: the order has an active shipment already.
      if (claimed.error.code === '23505') return null;
      throw new Error(`${claimed.error.code} ${claimed.error.message}`);
    }
    return (claimed.data as { id: number }).id;
  },

  async claimRetry(id, draft, attempts) {
    const claimed = await db()
      .from('shipments')
      .update({ ...draftColumns(draft), status: 'booking', attempts, error: null, retry_at: null, updated_at: utc(new Date()) })
      .eq('id', id)
      .eq('status', 'failed')
      .select('id');
    if (claimed.error) {
      if (claimed.error.code === '23505') return false;
      throw new Error(`${claimed.error.code} ${claimed.error.message}`);
    }
    return (claimed.data ?? []).length === 1;
  },

  async update(id, fields) {
    check(await db().from('shipments').update(updateColumns(fields)).eq('id', id));
  },

  async insertFailed(draft, error, retryAt) {
    const inserted = check(
      await db()
        .from('shipments')
        .insert({ ...draftColumns(draft), status: 'failed', attempts: 1, error: error.slice(0, 500), retry_at: retryAt ? utc(retryAt) : null })
        .select('id')
        .single(),
    ) as { id: number };
    return inserted.id;
  },

  // By updated_at, not created_at: a retry reuses an older row and claims it anew.
  async releaseStale(before, message, retryAutoUnder, orderId) {
    const stale = (columns: Record<string, unknown>) => {
      const query = db().from('shipments').update(columns).eq('status', 'booking').lt('updated_at', utc(before));
      return orderId === undefined ? query : query.eq('order_id', orderId);
    };
    const now = utc(new Date());
    // An automatic booking under its limit: the cron tries again (asking the courier first).
    check(await stale({ status: 'failed', error: message, retry_at: now, updated_at: now }).eq('auto', true).lt('attempts', retryAutoUnder));
    check(await stale({ status: 'failed', error: message, retry_at: null, updated_at: now }));
  },

  async dueRetries(now, maxAttempts, limit) {
    const rows = check(
      await db()
        .from('shipments')
        .select('*')
        .eq('status', 'failed')
        .eq('auto', true)
        .not('retry_at', 'is', null)
        .lte('retry_at', utc(now))
        .lt('attempts', maxAttempts)
        .order('retry_at', { ascending: true })
        .limit(limit),
    ) as ShipmentDbRow[];
    return rows.map(record);
  },
};

/** The live dependencies: the configured courier, the database, the clock. */
export function bookingDeps(provider: CourierProvider | null = courierProvider()): BookingDeps {
  return {
    provider,
    now: () => new Date(),
    settings: courierBookingSettings,
    cities: courierCityList,
    order: loadBookingOrder,
    shipments: shipmentStore,
  };
}

/** The automatic booking of an order just placed or paid (run in `after()`; never throws). */
export function autoBookOrder(orderId: number | string): Promise<AutoOutcome> {
  return autoBook(bookingDeps(), orderId);
}
