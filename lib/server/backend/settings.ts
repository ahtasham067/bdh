import 'server-only';
import type { RateCard } from '@/lib/courier-rate-card';
import { shipmentTypesFrom, type CourierBookingSettings } from '@/lib/courier-settings';
import { check, db } from './data';
import type { DeliverySettings } from './delivery';

// The store's delivery settings (store_settings, one row): the courier's rate card, the origin city (the
// shop's own: its customers get the "local" prices), the default weight of a product without one, the
// order subtotal from which delivery is free (0 turns that off), and the minimum order amount (0 = none,
// lib/minimum-order.ts). Pricing itself: lib/server/backend/delivery.ts and lib/server/courier-tariff.ts.
// The rates live in the database only (20261125000002 seeds the contract's): the code holds none.

export type { DeliverySettings } from './delivery';

interface SettingsRow {
  free_delivery_threshold: string | number;
  minimum_order_amount: string | number | null;
  courier_rate_card: RateCard;
  courier_origin_city: string;
  default_weight_grams: number;
}

const SETTINGS_COLUMNS = 'free_delivery_threshold, minimum_order_amount, courier_rate_card, courier_origin_city, default_weight_grams';

/** The settings row (id 1), which every migration and seed keeps. */
export async function deliverySettings(): Promise<DeliverySettings> {
  const rows = check(await db().from('store_settings').select(SETTINGS_COLUMNS).eq('id', 1).limit(1)) as unknown as SettingsRow[];
  const row = rows[0];
  if (!row) throw new Error('store_settings has no row 1: run the migrations (they create it) or supabase/seed.sql');
  return {
    rateCard: row.courier_rate_card,
    originCity: row.courier_origin_city,
    defaultWeightGrams: Number(row.default_weight_grams),
    freeDeliveryThreshold: Number(row.free_delivery_threshold),
    minimumOrderAmount: Number(row.minimum_order_amount ?? 0),
  };
}

/** Saves the free-delivery amount and the minimum order (PUT /settings). */
export async function saveDeliverySettings(settings: Pick<DeliverySettings, 'freeDeliveryThreshold' | 'minimumOrderAmount'>): Promise<void> {
  check(
    await db()
      .from('store_settings')
      .update({
        free_delivery_threshold: settings.freeDeliveryThreshold,
        minimum_order_amount: settings.minimumOrderAmount,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1),
  );
}

/**
 * Saves the Delivery charges page (PUT /delivery-charges): the rate card, the origin city, the default
 * weight and the free-delivery amount together, through save_delivery_charges, which checks the admin's
 * right again.
 */
export async function saveDeliveryCharges(
  adminId: number,
  settings: Pick<DeliverySettings, 'rateCard' | 'originCity' | 'defaultWeightGrams' | 'freeDeliveryThreshold'>,
): Promise<void> {
  check(
    await db().rpc('save_delivery_charges', {
      p_admin_id: adminId,
      p_rate_card: settings.rateCard,
      p_origin_city: settings.originCity,
      p_default_weight_grams: settings.defaultWeightGrams,
      p_free_delivery_threshold: settings.freeDeliveryThreshold,
    }),
  );
}

/**
 * Automatic courier booking (20261128000001): the switch, Leopards' shipment type names and the origin city
 * (where parcels leave from), as the booking reads them (lib/server/backend/courier-booking.ts).
 */
export async function courierBookingSettings(): Promise<CourierBookingSettings & { originCity: string }> {
  const rows = check(
    await db().from('store_settings').select('courier_auto_book, courier_shipment_types, courier_origin_city').eq('id', 1).limit(1),
  ) as unknown as { courier_auto_book: boolean; courier_shipment_types: unknown; courier_origin_city: string }[];
  const row = rows[0];
  if (!row) throw new Error('store_settings has no row 1: run the migrations (they create it) or supabase/seed.sql');
  return { autoBook: row.courier_auto_book === true, shipmentTypes: shipmentTypesFrom(row.courier_shipment_types), originCity: row.courier_origin_city };
}

/** Saves the switch and the names together, through save_courier_booking_settings (which checks the admin's right again). */
export async function saveCourierBookingSettings(adminId: number, settings: CourierBookingSettings): Promise<void> {
  check(
    await db().rpc('save_courier_booking_settings', {
      p_admin_id: adminId,
      p_auto_book: settings.autoBook,
      p_shipment_types: settings.shipmentTypes,
    }),
  );
}
