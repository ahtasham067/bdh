import 'server-only';
import { formatCurrency } from '@/lib/currency';
import { distanceCharge } from '@/lib/delivery-pricing';
import type { RoadDistance } from '@/lib/server/road-distance';
import type { ParamValue } from './http';

// What delivery costs (added after the port), in one of two modes the admin chooses:
// * fixed ('flat'): the admin's fixed charge (DELIVERY_STANDARD_CHARGE until one is saved);
// * by distance: the road distance from the shop to the customer's pin (openrouteservice, asked here
//   on the server) at a rate per km, never below a minimum charge, with no delivery beyond a maximum
//   distance. A distance that can't be worked out is never priced: the order waits for a real one.
// Either way an order of the free-delivery amount or more is delivered free. Only the server prices.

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
  /** The shop (dispatch) location distances are measured from. */
  storeLocation: LatLng | null;
  deliveryRatePerKm: number | null;
  deliveryMinCharge: number | null;
  deliveryMaxKm: number | null;
  /** On the same settings row: the least an online order's items must come to (0 = none; lib/minimum-order.ts). */
  minimumOrderAmount: number;
}

/** The settings an admin can change, as store_settings holds them (fixed charge null: the env's). */
export interface EditableDeliverySettings {
  freeDeliveryThreshold: number;
  deliveryPricing: DeliveryPricing;
  storeLocation: LatLng | null;
  fixedDeliveryCharge: number | null;
  deliveryRatePerKm: number | null;
  deliveryMinCharge: number | null;
  deliveryMaxKm: number | null;
  minimumOrderAmount: number;
}

export type DeliveryProblem = 'not_configured' | 'no_route' | 'failed';

export interface DeliveryQuote {
  pricing: DeliveryPricing;
  /**
   * priced: `charge` is set; needs_location: no pin yet; outside_area: beyond the maximum distance;
   * unavailable: the road distance couldn't be worked out (`problem` says why).
   */
  status: 'priced' | 'needs_location' | 'outside_area' | 'unavailable';
  charge: number | null;
  /** Road km (or, outside the area, at least this far in a straight line). */
  distanceKm: number | null;
  maxKm: number | null;
  location: LatLng | null;
  problem?: DeliveryProblem;
}

export type RoadDistanceFn = (from: LatLng, to: LatLng) => Promise<RoadDistance>;

export const DELIVERY_LIMITS = { maxCharge: 100_000, minKm: 0.5, maxKm: 100, maxThreshold: 10_000_000 } as const;

export const DELIVERY_MESSAGES = {
  needsLocation: 'Please set your delivery location on the map so we can work out the delivery charge.',
  invalidLocation: 'The delivery location is not valid. Please set it again on the map.',
  threshold: 'Enter the free-delivery amount as a number of 0 or more (0 turns free delivery off).',
  pricing: 'Choose how delivery is charged: a fixed charge, or by distance from the shop.',
  fixedCharge: 'Enter the fixed delivery charge as a whole number of rupees, 0 or more.',
  storeLocation: "Set the shop's location on the map (latitude between -90 and 90, longitude between -180 and 180).",
  rate: 'Enter the rate per km as a whole number of rupees, 0 or more.',
  minCharge: 'Enter the minimum delivery charge as a whole number of rupees, 0 or more.',
  maxKm: 'Enter the maximum delivery distance in km, from 0.5 to 100.',
  minimumOrder: 'Enter the minimum order amount as a whole number of rupees, 0 or more (0 means no minimum).',
  distanceNeeds: "To charge by distance, set the shop's location, the rate per km, the minimum charge and the maximum distance.",
  routesMissing: "Road distance isn't set up on the server yet (ORS_API_KEY), so delivery can't be charged by distance.",
  failed: "We couldn't work out the road distance to your location right now. Please try again in a moment.",
  noRoute: "We couldn't find a road to this location. Please move the pin onto the nearest street.",
  notConfigured: "Delivery by distance isn't available right now. Please call or WhatsApp us to place your order.",
} as const;

/** "9", "12.4": kilometres as people read them. */
export const formatKm = (km: number) => String(Number(km.toFixed(1)));

export function outsideAreaMessage(maxKm: number): string {
  return `Sorry, we don't deliver to this location yet: we deliver within ${formatKm(maxKm)} km of our shop by road.`;
}

export function unavailableMessage(problem: DeliveryProblem | undefined): string {
  if (problem === 'no_route') return DELIVERY_MESSAGES.noRoute;
  if (problem === 'not_configured') return DELIVERY_MESSAGES.notConfigured;
  return DELIVERY_MESSAGES.failed;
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

/** Whether distance pricing has everything it needs. */
export function distanceReady(settings: DeliverySettings): boolean {
  return Boolean(settings.storeLocation) && settings.deliveryRatePerKm !== null && settings.deliveryMinCharge !== null && settings.deliveryMaxKm !== null;
}

/**
 * What delivery costs for this subtotal and pin, in the mode the admin chose. A fixed charge ignores
 * the pin; by distance, only a road distance worked out here is ever priced.
 */
export async function quoteDelivery(subtotal: number, location: LatLng | null, settings: DeliverySettings, roadDistance: RoadDistanceFn): Promise<DeliveryQuote> {
  const free = settings.freeDeliveryThreshold > 0 && subtotal >= settings.freeDeliveryThreshold;
  if (settings.deliveryPricing !== 'distance') {
    return { pricing: 'flat', status: 'priced', charge: free ? 0 : settings.deliveryCharge, distanceKm: null, maxKm: null, location: null };
  }
  const maxKm = settings.deliveryMaxKm;
  const unavailable = (problem: DeliveryProblem, distance: number | null = null): DeliveryQuote => ({
    pricing: 'distance',
    status: 'unavailable',
    charge: null,
    distanceKm: distance,
    maxKm,
    location,
    problem,
  });
  if (!distanceReady(settings) || maxKm === null) return unavailable('not_configured');
  if (!location) return { pricing: 'distance', status: 'needs_location', charge: null, distanceKm: null, maxKm, location: null };

  const shop = settings.storeLocation as LatLng;
  // Farther than the maximum in a straight line: farther by road too, so the route isn't asked for.
  const straight = distanceKm(shop, location);
  if (straight > maxKm) return { pricing: 'distance', status: 'outside_area', charge: null, distanceKm: straight, maxKm, location };

  const road = await roadDistance(shop, location);
  if (!road.ok) return unavailable(road.reason);
  if (!Number.isFinite(road.km) || road.km < 0) return unavailable('failed');
  if (road.km > maxKm) return { pricing: 'distance', status: 'outside_area', charge: null, distanceKm: road.km, maxKm, location };
  const charge = distanceCharge(road.km, settings.deliveryRatePerKm as number, settings.deliveryMinCharge as number);
  return { pricing: 'distance', status: 'priced', charge: free ? 0 : charge, distanceKm: road.km, maxKm, location };
}

/** The settings as GET /settings and the quote show them (the fixed charge as it applies). */
export function publicSettings(settings: DeliverySettings): DeliverySettings {
  const { deliveryCharge, freeDeliveryThreshold, deliveryPricing, storeLocation, deliveryRatePerKm, deliveryMinCharge, deliveryMaxKm, minimumOrderAmount } =
    settings;
  return { deliveryCharge, freeDeliveryThreshold, deliveryPricing, storeLocation, deliveryRatePerKm, deliveryMinCharge, deliveryMaxKm, minimumOrderAmount };
}

const DELIVERY_FIELDS = ['freeDeliveryThreshold', 'deliveryPricing', 'storeLocation', 'fixedDeliveryCharge', 'deliveryRatePerKm', 'deliveryMinCharge', 'deliveryMaxKm'];
const FIELDS = [...DELIVERY_FIELDS, 'minimumOrderAmount'];

/** Whole rupees from 0 to the cap, or NaN. */
const rupees = (value: unknown) => {
  const amount = numberOf(value);
  return Number.isInteger(amount) && amount >= 0 && amount <= DELIVERY_LIMITS.maxCharge ? amount : Number.NaN;
};

/**
 * PUT /settings: any of the fields, checked and merged into the current values. Without any of them it
 * is the free-delivery message, as before the other settings existed. Distance pricing also needs the
 * server's Routes key (`routesReady`), checked when a delivery setting is sent: the minimum order
 * amount alone can always be saved.
 */
export function parseDeliverySettingsUpdate(
  params: Record<string, unknown>,
  current: EditableDeliverySettings,
  routesReady: boolean,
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

  if (given('fixedDeliveryCharge')) {
    const amount = rupees(params.fixedDeliveryCharge);
    if (Number.isNaN(amount)) errors.push(DELIVERY_MESSAGES.fixedCharge);
    else next.fixedDeliveryCharge = amount;
  }

  if (given('storeLocation')) {
    if (params.storeLocation === null) next.storeLocation = null;
    else {
      const location = toLatLng(params.storeLocation);
      if (location) next.storeLocation = location;
      else errors.push(DELIVERY_MESSAGES.storeLocation);
    }
  }

  if (given('deliveryRatePerKm')) {
    const amount = rupees(params.deliveryRatePerKm);
    if (Number.isNaN(amount)) errors.push(DELIVERY_MESSAGES.rate);
    else next.deliveryRatePerKm = amount;
  }

  if (given('deliveryMinCharge')) {
    const amount = rupees(params.deliveryMinCharge);
    if (Number.isNaN(amount)) errors.push(DELIVERY_MESSAGES.minCharge);
    else next.deliveryMinCharge = amount;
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

  if (errors.length === 0 && next.deliveryPricing === 'distance' && DELIVERY_FIELDS.some(given)) {
    if (!next.storeLocation || next.deliveryRatePerKm === null || next.deliveryMinCharge === null || next.deliveryMaxKm === null) {
      errors.push(DELIVERY_MESSAGES.distanceNeeds);
    } else if (!routesReady) {
      errors.push(DELIVERY_MESSAGES.routesMissing);
    }
  }
  return { next, errors };
}
