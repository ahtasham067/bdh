import 'server-only';
import { sendCourierAlert } from '@/lib/server/courier-alert';
import { courierProvider, type CourierProvider, type Tracking } from '@/lib/server/courier';
import { queueOrderPush } from '@/lib/server/push';
import { orderStatusFor, stageOf } from '@/lib/tracking-stages';
import { check, db } from './data';

// A booked parcel's tracking (docs/COURIER.md, "Tracking"): what the courier says about it, saved on its
// shipment by staff's Refresh, the courier-sync job (every 30 minutes) and the public /track page, which
// asks the courier at most every few minutes (REFRESH_AFTER_MS). The order follows its parcel: picked up,
// in transit or out for delivery makes it On the way, delivered makes it Delivered (final); a parcel
// coming back leaves the order as it is and emails the shop once. Each move pushes the mobile app's
// "on the way" (with the tracking number) or "delivered" (lib/server/push.ts, once per phone).

/** A shipments row as the courier pages read it. */
export interface ShipmentRow {
  id: number;
  order_id: number;
  provider: string;
  status: string;
  tracking_number: string | null;
  slip_url: string | null;
  cod_amount: string | number;
  weight_grams: number;
  pieces: number;
  destination_city_id: string | null;
  destination_city_name: string | null;
  special_instructions: string | null;
  courier_status: string | null;
  courier_status_at: string | null;
  tracking_events: { status: string; at: string | null; detail?: string | null }[];
  delivered: boolean;
  error: string | null;
  sync_failures: number;
  last_synced_at: string | null;
  booked_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at?: string;
  returned_alerted_at?: string | null;
  auto: boolean;
  attempts: number;
  retry_at: string | null;
  service: string | null;
  shipment_type: string | null;
}

/** The public page asks the courier again only once the saved answer is this old. */
export const REFRESH_AFTER_MS = 5 * 60 * 1000;

export const utcNow = () => new Date().toISOString().replace('Z', '');
export const fromUtc = (value: string | null | undefined) => (value ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`) : null);

/** Saves what the courier says about a parcel. */
export async function saveTracking(shipment: Pick<ShipmentRow, 'id'>, tracking: Tracking): Promise<void> {
  check(
    await db()
      .from('shipments')
      .update({
        courier_status: tracking.status.slice(0, 100),
        courier_status_at: tracking.at ? tracking.at.replace('Z', '') : utcNow(),
        tracking_events: tracking.events.slice(-50),
        delivered: tracking.delivered,
        sync_failures: 0,
        last_synced_at: utcNow(),
        updated_at: utcNow(),
      })
      .eq('id', shipment.id),
  );
}

/** The order statuses a parcel's step may move on from (never back, never from Delivered or Cancelled). */
const MOVES_FROM = {
  'on-the-way': ['pending', 'approved'],
  delivered: ['pending', 'approved', 'on-the-way', 'on_the_way'],
} as const;

/**
 * The order follows its parcel: On the way once picked up, Delivered once delivered. A returned parcel
 * changes nothing on the order but emails the shop, once. Returns the order status set, or null.
 */
export async function followCourier(row: Pick<ShipmentRow, 'id' | 'order_id'>, tracking: Tracking): Promise<string | null> {
  const stage = stageOf(tracking.status, tracking.delivered);
  if (stage === 'returned') {
    const marked = check(
      await db().from('shipments').update({ returned_alerted_at: utcNow() }).eq('id', row.id).is('returned_alerted_at', null).select('id'),
    ) as { id: number }[];
    if (marked.length > 0) await sendCourierAlert({ kind: 'returned', orderId: row.order_id, reason: tracking.status });
    return null;
  }
  const next = orderStatusFor(stage);
  if (!next) return null;
  const moved = check(
    await db()
      .from('orders')
      .update({ status: next, updated_at: utcNow() })
      .eq('id', row.order_id)
      .in('status', [...MOVES_FROM[next]])
      .select('id'),
  ) as { id: number }[];
  if (moved.length === 0) return null;
  console.info(`[courier] order ${row.order_id}: ${next} (the courier says ${stage.replace(/_/g, ' ')})`);
  queueOrderPush(row.order_id, [next === 'delivered' ? 'delivered' : 'on_the_way']);
  return next;
}

/** Saves the courier's tracking on the shipment, and moves the order with it (followCourier). */
export async function recordTracking(row: Pick<ShipmentRow, 'id' | 'order_id'>, tracking: Tracking): Promise<void> {
  await saveTracking(row, tracking);
  await followCourier(row, tracking);
}

/** Whether a booked parcel's saved tracking is old enough to ask the courier again. */
export function needsRefresh(row: Pick<ShipmentRow, 'status' | 'delivered' | 'last_synced_at' | 'tracking_number'>, now = Date.now()): boolean {
  if (row.status !== 'booked' || row.delivered || !row.tracking_number) return false;
  const last = fromUtc(row.last_synced_at);
  return !last || now - last.getTime() >= REFRESH_AFTER_MS;
}

/**
 * The parcel's tracking, asked of the courier when the saved one is stale (and the courier that booked it
 * is the one set up now); a courier failure keeps the saved one. Returns the row as saved now.
 */
export async function freshShipment(row: ShipmentRow, provider: CourierProvider | null = courierProvider()): Promise<ShipmentRow> {
  if (!provider || provider.name !== row.provider || !needsRefresh(row)) return row;
  try {
    await recordTracking(row, await provider.track(row.tracking_number!));
  } catch (error) {
    console.warn(`[courier] order ${row.order_id}: tracking not refreshed (${error instanceof Error ? error.name : 'error'})`);
    return row;
  }
  const rows = check(await db().from('shipments').select('*').eq('id', row.id).limit(1)) as ShipmentRow[];
  return rows[0] ?? row;
}
