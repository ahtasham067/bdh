import 'server-only';
import { normalizePakistaniMobile } from '@/lib/phone';
import { courierProvider, courierLabel } from '@/lib/server/courier';
import { stageOf, STAGE_LABELS, type TrackingStage } from '@/lib/tracking-stages';
import { fromUtc, freshShipment, type ShipmentRow } from '../courier-tracking';
import { check, db } from '../data';
import { renderJson } from '../http';
import type { ActionContext } from '../router';

// POST /track (added with order tracking; public, rate-limited by app/api/track): where a parcel is, for
// the /track page and the mobile app. Asked by the tracking number, or by the order number with the
// phone number the order was placed with. It answers the step, the courier's words, the destination city
// and the dates only: never a name, an address, a phone number, an amount or the courier's notes. The
// courier is asked at most every few minutes (lib/server/backend/courier-tracking.ts).

export const TRACK_MESSAGES = {
  notFound: "We couldn't find a parcel with those details. Check the tracking number, or the order number and phone number.",
  invalid: 'Enter your tracking number, or your order number and the phone number you ordered with.',
  notBooked: "Your order hasn't been handed to the courier yet. Its tracking number comes on WhatsApp as soon as it is.",
} as const;

const TRACKING_NUMBER = /^[A-Za-z0-9-]{4,40}$/;

export interface TrackAnswer {
  booked: true;
  trackingNumber: string;
  courier: string;
  stage: TrackingStage;
  stageLabel: string;
  /** The courier's own words for where the parcel is. */
  status: string;
  city: string | null;
  bookedAt: string | null;
  updatedAt: string | null;
  events: { status: string; stage: TrackingStage; at: string | null }[];
}

const isoOf = (value: string | null | undefined) => fromUtc(value)?.toISOString() ?? null;

/** What the page shows of a shipment: no detail from the courier's events (they may name people). */
export function trackAnswer(row: ShipmentRow): TrackAnswer {
  const cancelled = row.status === 'cancelled';
  const status = cancelled ? 'Cancelled' : row.courier_status || 'Booked';
  const stage: TrackingStage = cancelled ? 'cancelled' : stageOf(status, row.delivered);
  const events = (Array.isArray(row.tracking_events) ? row.tracking_events : [])
    .filter((event) => event && typeof event.status === 'string')
    .map((event) => ({ status: event.status.slice(0, 100), stage: stageOf(event.status), at: event.at ?? null }));
  return {
    booked: true,
    trackingNumber: row.tracking_number ?? '',
    courier: courierLabel(row.provider),
    stage,
    stageLabel: STAGE_LABELS[stage],
    status,
    city: row.destination_city_name,
    bookedAt: isoOf(row.booked_at),
    updatedAt: isoOf(row.courier_status_at ?? row.last_synced_at ?? row.booked_at),
    events,
  };
}

const notFound = () => renderJson({ message: TRACK_MESSAGES.notFound }, 404);

/** The order's parcel: its booked (or cancelled) shipment, the newest first. */
async function orderShipment(orderId: number): Promise<ShipmentRow | null> {
  const rows = check(
    await db().from('shipments').select('*').eq('order_id', orderId).in('status', ['booked', 'cancelled']).order('id', { ascending: false }).limit(5),
  ) as ShipmentRow[];
  return rows.find((row) => row.status === 'booked') ?? rows[0] ?? null;
}

export async function lookup(ctx: ActionContext): Promise<Response> {
  const params = ctx.params as Record<string, unknown>;
  const trackingNumber = typeof params.trackingNumber === 'string' ? params.trackingNumber.trim() : '';
  const orderNumber = typeof params.orderId === 'string' || typeof params.orderId === 'number' ? String(params.orderId).trim().replace(/^#/, '') : '';
  const phone = normalizePakistaniMobile(params.phone);

  let row: ShipmentRow | null = null;
  if (trackingNumber) {
    if (!TRACKING_NUMBER.test(trackingNumber)) return renderJson({ message: TRACK_MESSAGES.invalid }, 422);
    // Case aside (a number typed in lowercase); the pattern above leaves no LIKE wildcard in it.
    const rows = check(
      await db()
        .from('shipments')
        .select('*')
        .ilike('tracking_number', trackingNumber)
        .in('status', ['booked', 'cancelled'])
        .order('id', { ascending: false })
        .limit(5),
    ) as ShipmentRow[];
    row = rows.find((entry) => entry.status === 'booked') ?? rows[0] ?? null;
    if (!row) return notFound();
  } else {
    const orderId = /^[1-9]\d{0,11}$/.test(orderNumber) ? Number(orderNumber) : null;
    if (!orderId || !phone) return renderJson({ message: TRACK_MESSAGES.invalid }, 422);
    const orders = check(await db().from('orders').select('id, users(phone_number), shipping_addresses(phone)').eq('id', orderId).limit(1)) as unknown as {
      id: number;
      users: { phone_number: string | null } | null;
      shipping_addresses: { phone: string | null }[];
    }[];
    const order = orders[0];
    // The phone the order was placed with (its address's, else the account's): anything else is "not found".
    const phones = [...(order?.shipping_addresses ?? []).map((address) => address.phone), order?.users?.phone_number].map((value) =>
      normalizePakistaniMobile(value),
    );
    if (!order || !phones.includes(phone)) return notFound();
    row = await orderShipment(order.id);
    if (!row) return renderJson({ booked: false, message: TRACK_MESSAGES.notBooked });
  }
  return renderJson(trackAnswer(await freshShipment(row, courierProvider())));
}
