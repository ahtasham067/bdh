import 'server-only';
import { courierProvider, type CourierProvider, type Tracking } from '@/lib/server/courier';
import { check, db } from './data';

// A booked parcel's tracking (docs/COURIER.md, "Tracking"): what the courier says about it, saved on its
// shipment by staff's Refresh, the courier-sync job and the public /track page. The page asks the courier
// at most every few minutes (REFRESH_AFTER_MS); between times it shows what was saved.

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
    await saveTracking(row, await provider.track(row.tracking_number!));
  } catch (error) {
    console.warn(`[courier] order ${row.order_id}: tracking not refreshed (${error instanceof Error ? error.name : 'error'})`);
    return row;
  }
  const rows = check(await db().from('shipments').select('*').eq('id', row.id).limit(1)) as ShipmentRow[];
  return rows[0] ?? row;
}
