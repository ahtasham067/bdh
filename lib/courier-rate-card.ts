// The courier's rate card (Leopards COD tariff, the owner's contract, Appendix B): what each service
// costs by the parcel's weight, as the admin edits it (Store → Delivery charges) and the database keeps it
// (store_settings.courier_rate_card, checked by courier_rate_card_valid in 20261125000002). Shared by the
// admin page and the server: the card's shape, the services' names, and the checks with their messages.
// The charge itself is worked out on the server only (lib/server/courier-tariff.ts).

import { formatWeight } from './weight';

export const COURIER_SERVICE_CODES = ['express', 'economy', 'overland'] as const;
export type CourierServiceCode = (typeof COURIER_SERVICE_CODES)[number];

/** Which price column applies: the shop's own city ("local"), or any other city. */
export type CourierZone = 'local' | 'other';

export interface RateSlab {
  /** The heaviest parcel this slab prices, in grams ("up to 500 g"). */
  upToGrams: number;
  /** Rupees for a parcel to the origin city, and to any other city. */
  local: number;
  other: number;
}

export interface ServiceRates {
  /** Whether the service charges the origin city and other cities differently (else one price). */
  zoned: boolean;
  /** 1 to 10 slabs, limits ascending. */
  slabs: RateSlab[];
  /** Above the last slab: this much more for each step (or part of one) of `extraStepGrams`. */
  extraStepGrams: number;
  extraLocal: number;
  extraOther: number;
  /** The courier's fuel surcharge on the base charge, and GST on the base plus fuel, in percent. */
  fuelPercent: number;
  gstPercent: number;
}

export type RateCard = Record<CourierServiceCode, ServiceRates>;

export interface CourierService {
  code: CourierServiceCode;
  /** The courier's name for it (admin only: customers never see which service carries their order). */
  name: string;
  /** How long it takes (admin only). */
  transit: string;
  /** Speed order: on equal charges the faster service wins. */
  rank: number;
}

export const COURIER_SERVICES: readonly CourierService[] = [
  { code: 'express', name: 'Express / Overnight', transit: '24 hours to 3 working days', rank: 1 },
  { code: 'economy', name: 'Economy / Detain', transit: '3 to 4 working days', rank: 2 },
  { code: 'overland', name: 'Overland / Logistic', transit: '5 to 6 working days', rank: 3 },
];

export function courierService(code: string | null | undefined): CourierService | null {
  return COURIER_SERVICES.find((service) => service.code === code) ?? null;
}

export const RATE_CARD_LIMITS = {
  maxSlabs: 10,
  maxGrams: 1_000_000,
  maxPrice: 100_000,
  maxPercent: 100,
} as const;

export interface RateCardProblem {
  /** Where: "express.slabs.1.upToGrams", "economy.fuelPercent"… (the admin form marks that field). */
  path: string;
  message: string;
}

const DECIMALS = /^\d+(\.\d+)?$/;

/** A number from the form or the API: a number, or a plain decimal string ("1,000" allowed). */
function numeric(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.replace(/,/g, '').trim();
  return DECIMALS.test(text) ? Number(text) : null;
}

/** Whether a number has more than 2 decimal places (60.125, 1e-7). */
const beyondPaisa = (value: number) => Number(value.toFixed(2)) !== value;

/**
 * The card as the database keeps it, from what the admin sent, with the messages for what is wrong (in
 * form order). A service priced the same everywhere keeps one price: its "other" prices are its "local"
 * ones. Null when anything is wrong.
 */
export function parseRateCard(input: unknown): { card: RateCard | null; problems: RateCardProblem[] } {
  const problems: RateCardProblem[] = [];
  const add = (path: string, message: string) => problems.push({ path, message });
  const source = input !== null && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const card = {} as RateCard;

  for (const service of COURIER_SERVICES) {
    const raw = source[service.code];
    const entry = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
    if (!entry) {
      add(service.code, `${service.name}: its rates are missing.`);
      continue;
    }
    const zoned = entry.zoned === true;

    const money = (value: unknown, path: string, label: string): number => {
      const amount = numeric(value);
      if (amount === null) add(path, `${service.name}: enter ${label} in rupees.`);
      else if (amount < 0) add(path, `${service.name}: ${label} can't be negative.`);
      else if (amount > RATE_CARD_LIMITS.maxPrice) add(path, `${service.name}: ${label} can be at most ₨${RATE_CARD_LIMITS.maxPrice.toLocaleString('en-PK')}.`);
      else if (beyondPaisa(amount)) add(path, `${service.name}: ${label} can have at most 2 decimals.`);
      else return amount;
      return Number.NaN;
    };
    const grams = (value: unknown, path: string, label: string): number => {
      const amount = numeric(value);
      if (amount === null || !Number.isInteger(amount) || amount < 1 || amount > RATE_CARD_LIMITS.maxGrams) {
        add(path, `${service.name}: ${label} must be a whole number of grams from 1 g to ${formatWeight(RATE_CARD_LIMITS.maxGrams)}.`);
        return Number.NaN;
      }
      return amount;
    };
    const percent = (value: unknown, path: string, label: string): number => {
      const amount = numeric(value);
      if (amount === null || amount < 0 || amount > RATE_CARD_LIMITS.maxPercent || beyondPaisa(amount)) {
        add(path, `${service.name}: ${label} must be a percentage from 0 to 100, with at most 2 decimals.`);
        return Number.NaN;
      }
      return amount;
    };

    const rawSlabs = Array.isArray(entry.slabs) ? entry.slabs : [];
    if (rawSlabs.length === 0) add(`${service.code}.slabs`, `${service.name}: add at least one weight slab.`);
    if (rawSlabs.length > RATE_CARD_LIMITS.maxSlabs) add(`${service.code}.slabs`, `${service.name}: at most ${RATE_CARD_LIMITS.maxSlabs} weight slabs.`);
    const slabs: RateSlab[] = [];
    let previous = 0;
    rawSlabs.slice(0, RATE_CARD_LIMITS.maxSlabs).forEach((rawSlab, index) => {
      const slab = rawSlab !== null && typeof rawSlab === 'object' ? (rawSlab as Record<string, unknown>) : {};
      const path = `${service.code}.slabs.${index}`;
      const label = `slab ${index + 1}`;
      const upToGrams = grams(slab.upToGrams, `${path}.upToGrams`, `the weight limit of ${label}`);
      if (Number.isFinite(upToGrams) && upToGrams <= previous) {
        add(
          `${path}.upToGrams`,
          `${service.name}: ${label} must weigh more than ${formatWeight(previous)}, the slab before it (slabs go from light to heavy).`,
        );
      }
      if (Number.isFinite(upToGrams)) previous = Math.max(previous, upToGrams);
      const local = money(slab.local, `${path}.local`, zoned ? `the ${label} price within the origin city` : `the ${label} price`);
      const other = zoned ? money(slab.other, `${path}.other`, `the ${label} price to other cities`) : local;
      slabs.push({ upToGrams, local, other });
    });

    const extraStepGrams = grams(entry.extraStepGrams, `${service.code}.extraStepGrams`, 'the step above the last slab');
    const extraLocal = money(entry.extraLocal, `${service.code}.extraLocal`, zoned ? 'each further step within the origin city' : 'each further step');
    const extraOther = zoned ? money(entry.extraOther, `${service.code}.extraOther`, 'each further step to other cities') : extraLocal;
    const fuelPercent = percent(entry.fuelPercent, `${service.code}.fuelPercent`, 'the fuel surcharge');
    const gstPercent = percent(entry.gstPercent, `${service.code}.gstPercent`, 'GST');
    card[service.code] = { zoned, slabs, extraStepGrams, extraLocal, extraOther, fuelPercent, gstPercent };
  }
  return problems.length > 0 ? { card: null, problems } : { card, problems };
}

/** The card's limits and prices in a line, for the admin ("up to 250 g ₨100 / ₨150, …"). */
export function slabSummary(rates: ServiceRates): string {
  const price = (local: number, other: number) => (rates.zoned ? `₨${local} / ₨${other}` : `₨${local}`);
  const slabs = rates.slabs.map((slab) => `up to ${formatWeight(slab.upToGrams)} ${price(slab.local, slab.other)}`);
  return [...slabs, `each further ${formatWeight(rates.extraStepGrams)} ${price(rates.extraLocal, rates.extraOther)}`].join(', ');
}
