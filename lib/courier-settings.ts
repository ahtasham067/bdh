import { COURIER_SERVICE_CODES, courierService, type CourierServiceCode } from '@/lib/courier-rate-card';

// Automatic courier booking's settings (store_settings.courier_auto_book and courier_shipment_types,
// 20261128000001), shared by the admin's Delivery charges page and the server (docs/COURIER.md). Leopards'
// booking takes a shipment type by its own name; its document names only "overnight", so the admin types
// the names Leopards gives for each of our services. A blank name: orders charged for that service wait
// for staff ("needs attention") instead of being sent under a guessed name.

export type ShipmentTypeNames = Record<CourierServiceCode, string>;

export interface CourierBookingSettings {
  /** Book every delivery order with the courier right after it is placed (or paid, when paid online). */
  autoBook: boolean;
  shipmentTypes: ShipmentTypeNames;
}

export const DEFAULT_SHIPMENT_TYPES: ShipmentTypeNames = { express: 'overnight', economy: '', overland: '' };

/** What the database's check allows: letters, digits, spaces, _ and -, at most 50. */
export const SHIPMENT_TYPE_PATTERN = /^[A-Za-z0-9 _-]{0,50}$/;

export interface CourierSettingsProblem {
  field: 'autoBook' | `shipmentTypes.${CourierServiceCode}`;
  message: string;
}

/** The settings a request sends, checked; the problems in words, one per field. */
export function parseCourierBookingSettings(input: unknown): { settings: CourierBookingSettings | null; problems: CourierSettingsProblem[] } {
  const body = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const problems: CourierSettingsProblem[] = [];
  if (typeof body.autoBook !== 'boolean') problems.push({ field: 'autoBook', message: 'Choose whether orders are booked automatically.' });
  const given = (typeof body.shipmentTypes === 'object' && body.shipmentTypes !== null ? body.shipmentTypes : {}) as Record<string, unknown>;
  const shipmentTypes = { ...DEFAULT_SHIPMENT_TYPES };
  for (const code of COURIER_SERVICE_CODES) {
    const value = given[code] ?? '';
    const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : null;
    if (name === null || !SHIPMENT_TYPE_PATTERN.test(name)) {
      problems.push({
        field: `shipmentTypes.${code}`,
        message: `Leopards' name for ${courierService(code)!.name}: letters, digits, spaces, _ and - only, at most 50.`,
      });
    } else {
      shipmentTypes[code] = name;
    }
  }
  return problems.length > 0 ? { settings: null, problems } : { settings: { autoBook: body.autoBook as boolean, shipmentTypes }, problems };
}

/** The names as stored, with any missing or odd value read as blank. */
export function shipmentTypesFrom(stored: unknown): ShipmentTypeNames {
  const value = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>;
  const names = { ...DEFAULT_SHIPMENT_TYPES };
  for (const code of COURIER_SERVICE_CODES) {
    const name = value[code];
    names[code] = typeof name === 'string' && SHIPMENT_TYPE_PATTERN.test(name.trim()) ? name.trim() : '';
  }
  return names;
}
