import 'server-only';
import { formatCurrency } from '@/lib/currency';
import { courierService, type CourierServiceCode, type CourierZone, type RateCard } from '@/lib/courier-rate-card';
import type { DeliveryType } from '@/lib/delivery-type';
import { toMoney, toPaisa } from '@/lib/money';
import { CITY_MESSAGES, listedCity, type DeliveryCity } from '@/lib/delivery-cities';
import { quoteCourier, type CourierQuote, type ServiceCharge } from '@/lib/server/courier-tariff';

// What delivery costs (docs/DELIVERY_AND_GUEST_CHECKOUT.md). An order is delivered by courier or picked
// up from the shop (Outlet 1, free). A delivery goes only to a city of the shop's list (Leopards' own
// cities, lib/delivery-cities.ts; none listed: no delivery at all) and is priced from the courier's rate
// card by the parcel's weight and the customer's city: every service is priced and the cheapest charged
// (lib/server/courier-tariff.ts holds the formula). The weight is the cart's: each line's catalog weight
// (lib/server/backend/pricing.ts), or the admin's default weight per piece for a product without one.
// An order of the free-delivery amount or more is delivered free (the shop pays the courier). Only the
// server prices; customers see the charge, never the service or its time.

export interface DeliverySettings {
  rateCard: RateCard;
  /** The shop's own city: its customers get the courier's "local" prices. */
  originCity: string;
  /** Grams counted per piece of a product without a weight. */
  defaultWeightGrams: number;
  /** Items subtotal from which delivery is free; 0: never. */
  freeDeliveryThreshold: number;
  /** Items subtotal an online order needs (lib/minimum-order.ts); 0: none. */
  minimumOrderAmount: number;
}

export const DELIVERY_LIMITS = { maxCharge: 100_000, maxThreshold: 10_000_000 } as const;

export const DELIVERY_MESSAGES = {
  needsCity: 'Please choose your city from the list, so we can work out the delivery charge.',
  unknownCity: CITY_MESSAGES.required,
  unavailable: CITY_MESSAGES.unavailable,
  invalidType: 'Please choose delivery or pickup from the shop.',
  urgentGone: "Urgent delivery isn't offered any more. Please choose delivery or pickup from the shop.",
  invalidOption: 'Please choose delivery or pickup from the shop.',
  threshold: 'Enter the free-delivery amount as a number of 0 or more (0 turns free delivery off).',
  minimumOrder: 'Enter the minimum order amount as a whole number of rupees, 0 or more (0 means no minimum).',
} as const;

export function changedChargeMessage(charge: number, city: string | null): string {
  return `The delivery charge${city ? ` to ${city}` : ''} is now ${formatCurrency(charge)}. Please check your order and place it again.`;
}

/** What the weight of a cart line needs: one unit's catalog weight (null: unknown), how many, and pieces per unit. */
export interface WeighedLine {
  weightGrams: number | null;
  quantity: number;
  packSize: number | null;
}

/** The parcel's weight: each line's units at their weight, a unit of unknown weight at the default per piece. */
export function cartWeight(lines: readonly WeighedLine[], defaultWeightGrams: number): { grams: number; defaultedLines: number } {
  let grams = 0;
  let defaultedLines = 0;
  for (const line of lines) {
    const quantity = Number.isInteger(line.quantity) && line.quantity > 0 ? line.quantity : 0;
    if (quantity === 0) continue;
    if (line.weightGrams === null) defaultedLines += 1;
    const unit = line.weightGrams ?? defaultWeightGrams * (line.packSize ?? 1);
    grams += unit * quantity;
  }
  return { grams, defaultedLines };
}

/** What an order keeps of its delivery quote (orders.delivery_quote), so later rate changes never alter it. */
export interface DeliverySnapshot {
  version: 1;
  city: string;
  /** Leopards' id of the city (the booking sends it); null when Leopards lists the name twice. Older orders have none. */
  cityId?: string | null;
  originCity: string;
  zone: CourierZone;
  weightGrams: number;
  defaultWeightGrams: number;
  /** Cart lines whose product had no weight (counted at the default). */
  defaultedLines: number;
  freeDeliveryThreshold: number;
  /** Delivered free (the items reached the free-delivery amount): the shop pays the chosen service's total. */
  free: boolean;
  chosen: CourierServiceCode;
  services: ServiceCharge[];
  rateCard: RateCard;
}

export type DeliveryStatus = 'priced' | 'pickup' | 'needs_city' | 'unknown_city' | 'unavailable';

export interface DeliveryQuote {
  type: DeliveryType;
  status: DeliveryStatus;
  /** What the customer pays for delivery, rupees to the paisa; null while the city is missing or unknown. */
  charge: number | null;
  /** The city as the list names it (a delivery's). */
  city: string | null;
  weightGrams: number;
  defaultedLines: number;
  courier: CourierQuote | null;
  free: boolean;
  snapshot: DeliverySnapshot | null;
}

/**
 * The delivery charge of a cart or an order: 0 for a pickup; for a delivery, the cheapest service's total
 * for the cart's weight and the city (0 from the free-delivery amount), or no charge yet without a city
 * of the list (`cities`, the shop's city list). With no cities listed at all, delivery is unavailable.
 */
export function quoteDelivery({
  type,
  city,
  subtotal,
  lines,
  settings,
  cities,
}: {
  type: DeliveryType;
  city: unknown;
  subtotal: number;
  lines: readonly WeighedLine[];
  settings: DeliverySettings;
  cities: readonly DeliveryCity[];
}): DeliveryQuote {
  const weight = cartWeight(lines, settings.defaultWeightGrams);
  const base = { type, weightGrams: weight.grams, defaultedLines: weight.defaultedLines, courier: null, free: false, snapshot: null };
  if (type === 'pickup') return { ...base, status: 'pickup', charge: 0, city: null };
  if (cities.length === 0) return { ...base, status: 'unavailable', charge: null, city: null };
  const threshold = settings.freeDeliveryThreshold;
  const free = threshold > 0 && toPaisa(subtotal) >= toPaisa(threshold);
  const blank = city === undefined || city === null || (typeof city === 'string' && city.trim() === '');
  const listed = listedCity(city, cities);
  // Without a listed city there is no charge yet, unless the items already reach the free-delivery
  // amount (free wherever it goes); an order still needs its city.
  if (!listed) return { ...base, status: blank ? 'needs_city' : 'unknown_city', charge: free ? 0 : null, city: null, free };
  const courier = quoteCourier(settings.rateCard, { weightGrams: Math.max(1, weight.grams), city: listed.name, originCity: settings.originCity });
  const snapshot: DeliverySnapshot = {
    version: 1,
    city: listed.name,
    cityId: listed.id,
    originCity: settings.originCity,
    zone: courier.zone,
    weightGrams: courier.weightGrams,
    defaultWeightGrams: settings.defaultWeightGrams,
    defaultedLines: weight.defaultedLines,
    freeDeliveryThreshold: threshold,
    free,
    chosen: courier.chosen.code,
    services: courier.services,
    rateCard: settings.rateCard,
  };
  return {
    ...base,
    weightGrams: courier.weightGrams,
    status: 'priced',
    charge: free ? 0 : courier.chosen.total,
    city: listed.name,
    courier,
    free,
    snapshot,
  };
}

/** A quote's message for a customer while the delivery has no listed city (or no list at all), else null. */
export function quoteMessage(quote: DeliveryQuote): string | null {
  if (quote.status === 'unavailable') return DELIVERY_MESSAGES.unavailable;
  if (quote.status === 'needs_city') return DELIVERY_MESSAGES.needsCity;
  if (quote.status === 'unknown_city') return DELIVERY_MESSAGES.unknownCity;
  return null;
}

/** An amount as create_order takes it: rupees to the paisa, as text ("7.60"). */
const money = (value: number) => toMoney(value).toFixed(2);

/**
 * The order's delivery columns for create_order: the type, the weight, the charge as calculated and where
 * the charge comes from, and for a delivery the service and the quote's snapshot. `setBy`: the staff
 * member who set the charge themselves on a phone order.
 */
export function deliveryColumns(
  quote: DeliveryQuote,
  { source = 'calculated', setBy = null }: { source?: 'calculated' | 'manual'; setBy?: number | null } = {},
): Record<string, unknown> {
  return {
    delivery_type: quote.type,
    delivery_weight_grams: String(Math.max(1, quote.weightGrams)),
    delivery_charge_calculated: money(quote.charge ?? 0),
    delivery_charge_source: source,
    ...(quote.courier && { delivery_service: quote.courier.chosen.code }),
    ...(quote.snapshot && { delivery_quote: quote.snapshot }),
    ...(setBy !== null && { delivery_charge_set_by: String(setBy) }),
  };
}

/** The service a stored snapshot chose, with its name and time (admin only). */
export function snapshotService(snapshot: DeliverySnapshot | null | undefined) {
  return snapshot ? courierService(snapshot.chosen) : null;
}

/** The settings GET /settings and the quote show (no rates: the shop's prices, not the courier's). */
export function publicSettings(settings: DeliverySettings): Pick<DeliverySettings, 'freeDeliveryThreshold' | 'minimumOrderAmount'> {
  return { freeDeliveryThreshold: settings.freeDeliveryThreshold, minimumOrderAmount: settings.minimumOrderAmount };
}

/** The PUT /settings field that sets delivery (the Delivery right); the minimum order is a store setting. */
export const DELIVERY_FIELDS = ['freeDeliveryThreshold'];
const FIELDS = [...DELIVERY_FIELDS, 'minimumOrderAmount'];

const numberOf = (value: unknown): number => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value.replace(/,/g, '').trim());
  return Number.NaN;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The free-delivery amount from a request (0 to the cap, to the paisa), or NaN. */
export function parseThreshold(value: unknown): number {
  const amount = numberOf(value);
  return Number.isFinite(amount) && amount >= 0 && amount <= DELIVERY_LIMITS.maxThreshold ? round2(amount) : Number.NaN;
}

/**
 * PUT /settings: the free-delivery amount and the minimum order, checked and merged into the current
 * values. Without either it is the free-delivery message, as before the other settings existed. The
 * courier's rates, the origin city and the default weight are saved by PUT /delivery-charges.
 */
export function parseDeliverySettingsUpdate(
  params: Record<string, unknown>,
  current: Pick<DeliverySettings, 'freeDeliveryThreshold' | 'minimumOrderAmount'>,
): { next: Pick<DeliverySettings, 'freeDeliveryThreshold' | 'minimumOrderAmount'>; errors: string[] } {
  const next = { ...current };
  const errors: string[] = [];
  const given = (key: string) => key in params;

  if (given('freeDeliveryThreshold') || !FIELDS.some(given)) {
    const threshold = parseThreshold(params.freeDeliveryThreshold);
    if (Number.isNaN(threshold)) errors.push(DELIVERY_MESSAGES.threshold);
    else next.freeDeliveryThreshold = threshold;
  }
  if (given('minimumOrderAmount')) {
    const amount = numberOf(params.minimumOrderAmount);
    if (!Number.isInteger(amount) || amount < 0 || amount > DELIVERY_LIMITS.maxThreshold) errors.push(DELIVERY_MESSAGES.minimumOrder);
    else next.minimumOrderAmount = amount;
  }
  return { next, errors };
}
