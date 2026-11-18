import 'server-only';
import { formatCurrency } from '@/lib/currency';
import { distanceCharge } from '@/lib/delivery-pricing';
import { toPaisa } from '@/lib/money';
import type { DeliveryOption } from '@/lib/delivery-options';
import type { RoadDistance } from '@/lib/server/road-distance';
import type { ParamValue } from './http';

// What delivery costs (added after the port), in one of two modes the admin chooses:
// * fixed ('flat'): the admin's fixed charge (DELIVERY_STANDARD_CHARGE until one is saved);
// * by distance: inside a service radius around the shop (a straight line, the circle on the map),
//   a base charge plus a rate per km of the road distance from the shop to the customer's pin, never
//   below the optional minimum. When the road distance can't be worked out, the straight line is
//   used (and recorded). A pin outside the radius, or no pin because the map couldn't load, still
//   orders: its charge is "to be confirmed" and the shop sets it on the order (cash on delivery only).
// Any way an order of the free-delivery amount or more is delivered free. On top of the mode, the
// customer picks normal delivery (that charge) or urgent delivery (its own charge, inside the area,
// never free; lib/delivery-options.ts). Only the server prices.

export interface LatLng {
  lat: number;
  lng: number;
}

export type DeliveryPricing = 'flat' | 'distance';

export interface DeliverySettings {
  /** The fixed charge in effect: the admin's, or DELIVERY_STANDARD_CHARGE. */
  deliveryCharge: number;
  freeDeliveryThreshold: number;
  deliveryPricing: DeliveryPricing;
  /** The shop (dispatch) location distances are measured from, and the centre of the delivery area. */
  storeLocation: LatLng | null;
  /** By distance: charged on every delivery (null: none). */
  deliveryBaseCharge: number | null;
  deliveryRatePerKm: number | null;
  /** By distance: the least a delivery costs (null or 0: no minimum). */
  deliveryMinCharge: number | null;
  /** By distance: the service radius, in km in a straight line from the shop. */
  deliveryMaxKm: number | null;
  /** On the same settings row: the least an online order's items must come to (0 = none; lib/minimum-order.ts). */
  minimumOrderAmount: number;
  /** Urgent delivery: offered or not, and its charge. */
  urgentEnabled: boolean;
  urgentCharge: number | null;
}

/** The settings an admin can change, as store_settings holds them (fixed charge null: the env's). */
export interface EditableDeliverySettings {
  freeDeliveryThreshold: number;
  deliveryPricing: DeliveryPricing;
  storeLocation: LatLng | null;
  fixedDeliveryCharge: number | null;
  deliveryBaseCharge: number | null;
  deliveryRatePerKm: number | null;
  deliveryMinCharge: number | null;
  deliveryMaxKm: number | null;
  minimumOrderAmount: number;
  urgentEnabled: boolean;
  urgentCharge: number | null;
}

export type DeliveryProblem = 'not_configured' | 'urgent_off' | 'urgent_outside';

export interface DeliveryQuote {
  pricing: DeliveryPricing;
  /**
   * priced: `charge` is set; needs_location: no pin yet; to_confirm: outside the delivery area (or no
   * pin, the map having failed): the shop sets the charge on the order; unavailable: delivery by
   * distance isn't set up, or urgent delivery isn't offered here (`problem` says which).
   */
  status: 'priced' | 'needs_location' | 'to_confirm' | 'unavailable';
  /** The option priced: null for a request that names none (older pages; the mode's charge). */
  option?: DeliveryOption | null;
  charge: number | null;
  /** The km priced (road, else straight line), or how far outside the area the pin is. */
  distanceKm: number | null;
  /** How `distanceKm` was measured. */
  distanceSource?: 'road' | 'straight' | null;
  maxKm: number | null;
  location: LatLng | null;
  problem?: DeliveryProblem;
}

export type RoadDistanceFn = (from: LatLng, to: LatLng) => Promise<RoadDistance>;

export const DELIVERY_LIMITS = { maxCharge: 100_000, minKm: 0.5, maxKm: 100, maxThreshold: 10_000_000 } as const;

export const DELIVERY_MESSAGES = {
  needsLocation: 'Please set your delivery location on the map so we can work out the delivery charge.',
  invalidLocation: 'The delivery location is not valid. Please set it again on the map.',
  toConfirm: 'Delivery charges will be discussed. The shopkeeper will tell you.',
  threshold: 'Enter the free-delivery amount as a number of 0 or more (0 turns free delivery off).',
  pricing: 'Choose how delivery is charged: a fixed charge, or by distance from the shop.',
  fixedCharge: 'Enter the fixed delivery charge as a whole number of rupees, 0 or more.',
  storeLocation: "Set the shop's location on the map (latitude between -90 and 90, longitude between -180 and 180).",
  baseCharge: 'Enter the base charge as a whole number of rupees, 0 or more.',
  rate: 'Enter the rate per km as a whole number of rupees, 0 or more.',
  minCharge: 'Enter the minimum delivery charge as a whole number of rupees, 0 or more (0 means no minimum).',
  maxKm: 'Enter the delivery radius in km, from 0.5 to 100.',
  minimumOrder: 'Enter the minimum order amount as a whole number of rupees, 0 or more (0 means no minimum).',
  distanceNeeds: "To charge by distance, set the shop's location, the delivery radius and the rate per km.",
  notConfigured: "Delivery by distance isn't available right now. Please call or WhatsApp us to place your order.",
  urgentOff: "Urgent delivery isn't offered right now. Please choose normal delivery.",
  urgentOutside: 'Urgent delivery is only available inside our delivery area. Please choose normal delivery.',
  invalidOption: 'Choose normal or urgent delivery.',
  urgentCharge: 'Enter the urgent delivery charge as a whole number of rupees, 0 or more.',
  urgentNeedsCharge: 'To offer urgent delivery, enter its charge.',
} as const;

/** "9", "12.4": kilometres as people read them. */
export const formatKm = (km: number) => String(Number(km.toFixed(1)));

export function unavailableMessage(problem: DeliveryProblem | undefined): string {
  if (problem === 'urgent_off') return DELIVERY_MESSAGES.urgentOff;
  if (problem === 'urgent_outside') return DELIVERY_MESSAGES.urgentOutside;
  return DELIVERY_MESSAGES.notConfigured;
}

export function changedChargeMessage(charge: number): string {
  return `The delivery charge for your location is now ${formatCurrency(charge)}. Please check your order and place it again.`;
}

const EARTH_RADIUS_KM = 6371.0088;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/** Straight-line (great-circle) distance in km, to 2 decimals. A road is never shorter. */
export function distanceKm(from: LatLng, to: LatLng): number {
  const dLat = radians(to.lat - from.lat);
  const dLng = radians(to.lng - from.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.sin(dLng / 2) ** 2;
  return round(2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h))), 2);
}

const numberOf = (value: unknown): number => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value.replace(/,/g, '').trim());
  return Number.NaN;
};

const isHash = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof File);

/** A point given as { lat, lng } (numbers or numeric strings), to 6 decimals; null when out of range. */
export function toLatLng(value: unknown): LatLng | null {
  if (!isHash(value)) return null;
  const lat = numberOf(value.lat);
  const lng = numberOf(value.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: round(lat, 6), lng: round(lng, 6) };
}

/** The delivery pin of a request: absent (no pin yet), a valid point, or invalid. */
export function parseLocation(value: ParamValue | undefined): { location: LatLng | null; invalid: boolean } {
  if (value === undefined || value === null || value === '') return { location: null, invalid: false };
  const location = toLatLng(value);
  return { location, invalid: location === null };
}

/** Whether distance pricing has everything it needs (the base and the minimum may be left out). */
export function distanceReady(settings: DeliverySettings): boolean {
  return Boolean(settings.storeLocation) && settings.deliveryRatePerKm !== null && settings.deliveryMaxKm !== null;
}

export interface QuoteOptions {
  /** The page says its map couldn't load: no pin is coming, so the shop confirms the charge. */
  noPin?: boolean;
  /** For the log when the road distance fails. */
  log?: (message: string) => void;
}

/**
 * What delivery costs for this subtotal and pin, in the mode the admin chose. A fixed charge ignores
 * the pin; by distance, the pin must be inside the area to be priced.
 */
export async function quoteDelivery(
  subtotal: number,
  location: LatLng | null,
  settings: DeliverySettings,
  roadDistance: RoadDistanceFn,
  option: DeliveryOption | null = null,
  options: QuoteOptions = {},
): Promise<DeliveryQuote> {
  const quote = await modeQuote(subtotal, location, settings, roadDistance, option, options);
  // A request without an option (an older page) gets the quote it always got.
  if (option === null) return quote;
  if (option !== 'urgent') return { ...quote, option };
  // Urgent: offered, inside the area, at its own charge (never free).
  if (!settings.urgentEnabled || settings.urgentCharge === null) {
    return { ...quote, option, status: 'unavailable', charge: null, problem: 'urgent_off' };
  }
  if (quote.status === 'to_confirm') return { ...quote, option, status: 'unavailable', charge: null, problem: 'urgent_outside' };
  if (quote.status !== 'priced') return { ...quote, option };
  return { ...quote, option, charge: settings.urgentCharge };
}

/** What delivery costs in the admin's mode: the normal (or an older page's) delivery. */
async function modeQuote(
  subtotal: number,
  location: LatLng | null,
  settings: DeliverySettings,
  roadDistance: RoadDistanceFn,
  option: DeliveryOption | null,
  { noPin = false, log = (message) => console.warn(message) }: QuoteOptions,
): Promise<DeliveryQuote> {
  // Compared in paisa, never as floating-point rupees (the subtotal may have paisa).
  const free = settings.freeDeliveryThreshold > 0 && toPaisa(subtotal) >= toPaisa(settings.freeDeliveryThreshold);
  if (settings.deliveryPricing !== 'distance') {
    // Fixed: no pin needed (urgent delivery, offered across the area, keeps the pin it was given).
    return { pricing: 'flat', status: 'priced', charge: free ? 0 : settings.deliveryCharge, distanceKm: null, maxKm: null, location: option ? location : null };
  }
  const maxKm = settings.deliveryMaxKm;
  if (!distanceReady(settings) || maxKm === null) {
    return { pricing: 'distance', status: 'unavailable', charge: null, distanceKm: null, maxKm, location, problem: 'not_configured' };
  }
  if (!location) {
    return { pricing: 'distance', status: noPin ? 'to_confirm' : 'needs_location', charge: null, distanceKm: null, maxKm, location: null };
  }

  const shop = settings.storeLocation as LatLng;
  // The area is the circle on the map: a straight line from the shop.
  const straight = distanceKm(shop, location);
  if (straight > maxKm) {
    return { pricing: 'distance', status: 'to_confirm', charge: null, distanceKm: straight, distanceSource: 'straight', maxKm, location };
  }
  const road = await roadDistance(shop, location);
  const byRoad = road.ok && Number.isFinite(road.km) && road.km >= 0;
  if (!byRoad) log(`[delivery] road distance unavailable (${road.ok ? 'invalid' : road.reason}); priced by the straight line, ${straight} km`);
  const km = byRoad ? road.km : straight;
  const charge = distanceCharge(km, {
    baseCharge: settings.deliveryBaseCharge,
    ratePerKm: settings.deliveryRatePerKm as number,
    minCharge: settings.deliveryMinCharge,
  });
  return { pricing: 'distance', status: 'priced', charge: free ? 0 : charge, distanceKm: km, distanceSource: byRoad ? 'road' : 'straight', maxKm, location };
}

/** The settings as GET /settings and the quote show them (the fixed charge as it applies). */
export function publicSettings(settings: DeliverySettings): DeliverySettings {
  const {
    deliveryCharge,
    freeDeliveryThreshold,
    deliveryPricing,
    storeLocation,
    deliveryBaseCharge,
    deliveryRatePerKm,
    deliveryMinCharge,
    deliveryMaxKm,
    minimumOrderAmount,
    urgentEnabled,
    urgentCharge,
  } = settings;
  return {
    deliveryCharge,
    freeDeliveryThreshold,
    deliveryPricing,
    storeLocation,
    deliveryBaseCharge,
    deliveryRatePerKm,
    deliveryMinCharge,
    deliveryMaxKm,
    minimumOrderAmount,
    urgentEnabled,
    urgentCharge,
  };
}

/** The PUT /settings fields that set delivery (the Delivery section); the minimum order is a store setting. */
export const DELIVERY_FIELDS = [
  'freeDeliveryThreshold',
  'deliveryPricing',
  'storeLocation',
  'fixedDeliveryCharge',
  'deliveryBaseCharge',
  'deliveryRatePerKm',
  'deliveryMinCharge',
  'deliveryMaxKm',
  'urgentEnabled',
  'urgentCharge',
];
const FIELDS = [...DELIVERY_FIELDS, 'minimumOrderAmount'];

/** Whole rupees from 0 to the cap, or NaN. */
const rupees = (value: unknown) => {
  const amount = numberOf(value);
  return Number.isInteger(amount) && amount >= 0 && amount <= DELIVERY_LIMITS.maxCharge ? amount : Number.NaN;
};

/**
 * PUT /settings: any of the fields, checked and merged into the current values. Without any of them it
 * is the free-delivery message, as before the other settings existed. Distance pricing works without
 * the server's road-distance key too (the straight line is used then).
 */
export function parseDeliverySettingsUpdate(
  params: Record<string, unknown>,
  current: EditableDeliverySettings,
): { next: EditableDeliverySettings; errors: string[] } {
  const next: EditableDeliverySettings = { ...current };
  const errors: string[] = [];
  const given = (key: string) => key in params;

  if (given('freeDeliveryThreshold') || !FIELDS.some(given)) {
    const value = numberOf(params.freeDeliveryThreshold);
    if (!Number.isFinite(value) || value < 0 || value > DELIVERY_LIMITS.maxThreshold) errors.push(DELIVERY_MESSAGES.threshold);
    else next.freeDeliveryThreshold = round(value, 2);
  }

  if (given('deliveryPricing')) {
    if (params.deliveryPricing === 'flat' || params.deliveryPricing === 'distance') next.deliveryPricing = params.deliveryPricing;
    else errors.push(DELIVERY_MESSAGES.pricing);
  }

  // Amounts that may be left empty (none): the base charge, the minimum, urgent delivery's charge.
  for (const [key, message] of [
    ['deliveryBaseCharge', DELIVERY_MESSAGES.baseCharge],
    ['deliveryMinCharge', DELIVERY_MESSAGES.minCharge],
    ['urgentCharge', DELIVERY_MESSAGES.urgentCharge],
  ] as const) {
    if (!given(key)) continue;
    if (params[key] === null || params[key] === '') {
      next[key] = null;
      continue;
    }
    const amount = rupees(params[key]);
    if (Number.isNaN(amount)) errors.push(message);
    else next[key] = amount;
  }

  if (given('urgentEnabled')) next.urgentEnabled = params.urgentEnabled === true || params.urgentEnabled === 'true';

  for (const [key, message] of [
    ['fixedDeliveryCharge', DELIVERY_MESSAGES.fixedCharge],
    ['deliveryRatePerKm', DELIVERY_MESSAGES.rate],
  ] as const) {
    if (!given(key)) continue;
    const amount = rupees(params[key]);
    if (Number.isNaN(amount)) errors.push(message);
    else next[key] = amount;
  }

  if (given('storeLocation')) {
    if (params.storeLocation === null) next.storeLocation = null;
    else {
      const location = toLatLng(params.storeLocation);
      if (location) next.storeLocation = location;
      else errors.push(DELIVERY_MESSAGES.storeLocation);
    }
  }

  if (given('deliveryMaxKm')) {
    const km = numberOf(params.deliveryMaxKm);
    if (!Number.isFinite(km) || km < DELIVERY_LIMITS.minKm || km > DELIVERY_LIMITS.maxKm) errors.push(DELIVERY_MESSAGES.maxKm);
    else next.deliveryMaxKm = round(km, 2);
  }

  if (given('minimumOrderAmount')) {
    const amount = numberOf(params.minimumOrderAmount);
    if (!Number.isInteger(amount) || amount < 0 || amount > DELIVERY_LIMITS.maxThreshold) errors.push(DELIVERY_MESSAGES.minimumOrder);
    else next.minimumOrderAmount = amount;
  }

  if (errors.length === 0 && next.urgentEnabled && next.urgentCharge === null) errors.push(DELIVERY_MESSAGES.urgentNeedsCharge);
  if (errors.length === 0 && next.deliveryPricing === 'distance' && DELIVERY_FIELDS.some(given)) {
    if (!next.storeLocation || next.deliveryRatePerKm === null || next.deliveryMaxKm === null) errors.push(DELIVERY_MESSAGES.distanceNeeds);
  }
  return { next, errors };
}
