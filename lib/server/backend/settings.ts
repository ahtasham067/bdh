import 'server-only';
import { check, db } from './data';
import type { DeliverySettings, EditableDeliverySettings } from './delivery';

// The store's delivery settings (store_settings, one row): how delivery is charged (a fixed charge, or
// by distance inside a radius around the shop: base + rate per km), the fixed charge (DELIVERY_STANDARD_CHARGE until the admin saves
// one), the distance rule, and the order subtotal from which delivery is free (0 turns that off); and
// the minimum order amount (0 = none, lib/minimum-order.ts). Pricing itself: lib/server/backend/delivery.ts.

export type { DeliverySettings } from './delivery';

/** The store_settings column default, used while its row is missing. */
export const DEFAULT_FREE_DELIVERY_THRESHOLD = 4000;

export function standardDeliveryCharge(): number {
  const charge = Number.parseInt(process.env.DELIVERY_STANDARD_CHARGE ?? '', 10);
  return Number.isFinite(charge) && charge >= 0 ? charge : 89;
}

interface SettingsRow {
  free_delivery_threshold: string | number;
  delivery_pricing: string | null;
  store_latitude: string | number | null;
  store_longitude: string | number | null;
  fixed_delivery_charge: string | number | null;
  delivery_rate_per_km: string | number | null;
  delivery_min_charge: string | number | null;
  delivery_max_km: string | number | null;
  minimum_order_amount: string | number | null;
  delivery_base_charge: string | number | null;
  urgent_enabled: boolean | null;
  urgent_charge: string | number | null;
}

const SETTINGS_COLUMNS = [
  'free_delivery_threshold, delivery_pricing, store_latitude, store_longitude, fixed_delivery_charge',
  'delivery_rate_per_km, delivery_min_charge, delivery_max_km, minimum_order_amount',
  'delivery_base_charge, urgent_enabled, urgent_charge',
].join(', ');

const numberOrNull = (value: string | number | null | undefined) => (value === null || value === undefined ? null : Number(value));

/** The settings, with the admin's fixed charge as stored (null: DELIVERY_STANDARD_CHARGE). */
export async function deliverySettings(): Promise<DeliverySettings & Pick<EditableDeliverySettings, 'fixedDeliveryCharge'>> {
  const rows = check(await db().from('store_settings').select(SETTINGS_COLUMNS).eq('id', 1).limit(1)) as unknown as SettingsRow[];
  const row = rows[0];
  const storeLocation =
    row && row.store_latitude !== null && row.store_longitude !== null ? { lat: Number(row.store_latitude), lng: Number(row.store_longitude) } : null;
  const fixedDeliveryCharge = numberOrNull(row?.fixed_delivery_charge);
  return {
    deliveryCharge: fixedDeliveryCharge ?? standardDeliveryCharge(),
    fixedDeliveryCharge,
    freeDeliveryThreshold: Number(row?.free_delivery_threshold ?? DEFAULT_FREE_DELIVERY_THRESHOLD),
    // City zones are retired (20261117000002): anything but distance is the fixed charge.
    deliveryPricing: row?.delivery_pricing === 'distance' ? 'distance' : 'flat',
    storeLocation,
    deliveryBaseCharge: numberOrNull(row?.delivery_base_charge),
    deliveryRatePerKm: numberOrNull(row?.delivery_rate_per_km),
    deliveryMinCharge: numberOrNull(row?.delivery_min_charge),
    deliveryMaxKm: numberOrNull(row?.delivery_max_km),
    minimumOrderAmount: Number(row?.minimum_order_amount ?? 0),
    urgentEnabled: row?.urgent_enabled === true,
    urgentCharge: numberOrNull(row?.urgent_charge),
  };
}

/** Saves the admin's settings (the single row, id 1). */
export async function saveDeliverySettings(settings: EditableDeliverySettings): Promise<void> {
  check(
    await db()
      .from('store_settings')
      .upsert({
        id: 1,
        free_delivery_threshold: settings.freeDeliveryThreshold,
        delivery_pricing: settings.deliveryPricing,
        store_latitude: settings.storeLocation?.lat ?? null,
        store_longitude: settings.storeLocation?.lng ?? null,
        fixed_delivery_charge: settings.fixedDeliveryCharge,
        delivery_rate_per_km: settings.deliveryRatePerKm,
        delivery_min_charge: settings.deliveryMinCharge,
        delivery_max_km: settings.deliveryMaxKm,
        minimum_order_amount: settings.minimumOrderAmount,
        delivery_base_charge: settings.deliveryBaseCharge,
        urgent_enabled: settings.urgentEnabled,
        urgent_charge: settings.urgentCharge,
        updated_at: new Date().toISOString(),
      }),
  );
}
