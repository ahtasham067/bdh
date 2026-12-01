import 'server-only';
import { COST_DECIMALS, tooManyCostDecimals } from '@/lib/decimal-places';
import { parsePercent, percentOffPrice, percentProblem } from '@/lib/discount';
import type { ParamValue } from './http';
import { castBoolean, castDecimal, castInteger, numericValue } from './model';
import { WEIGHT_LIMITS } from '@/lib/weight';

// A product's sizes as the admin product form sends them (`product[sizes]`, a JSON list), each a
// variant with its own stock and its own single piece / pack prices and discounts. Validated here in
// full, then written by the sync_product_sizes function in one transaction.

export interface SizeInput {
  /** An existing size of the product; null for a new one. */
  id: number | null;
  size_name: string;
  size_code: string;
  sku: string | null;
  status: 'active' | 'inactive';
  is_default: boolean;
  stock: number | null;
  purchasing_price: string | null;
  sell_single: boolean;
  selling_price: string | null;
  discounted_price: string | null;
  sell_pack: boolean;
  pack_size: number | null;
  pack_price: string | null;
  pack_discounted_price: string | null;
  /** A discount as a percentage instead of a discounted price (added after the port); null: none. */
  discount_percent: number | null;
  pack_discount_percent: number | null;
  /** 'pack' or 'bulk' (added after the port): how the size sells its packs. */
  pack_mode: 'pack' | 'bulk';
  /** Grams per piece and per pack (added for delivery by weight); null: unknown, NaN: not a weight. */
  weight_grams: number | null;
  pack_weight_grams: number | null;
  /** The values as sent, for the number checks. */
  raw: Record<string, unknown>;
}

const MAX_SIZES = 30;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');

/** A discount of 0 (or none) is no discount. */
export function discountOrNull(value: string | null): string | null {
  return value === null || Number(value) === 0 ? null : value;
}

/** The form's JSON list of sizes; null when it can't be read. */
export function castSizes(value: ParamValue | undefined): SizeInput[] | null {
  if (typeof value !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = value.trim() === '' ? [] : JSON.parse(value);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const sizes: SizeInput[] = [];
  for (const entry of parsed) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const raw = entry as Record<string, unknown>;
    const scalar = (key: string) => {
      const value = raw[key];
      return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null;
    };
    const name = text(raw.size_name);
    sizes.push({
      id: raw.id === null || raw.id === undefined || raw.id === '' ? null : castInteger(scalar('id')),
      size_name: name,
      size_code: text(raw.size_code) || name,
      sku: text(raw.sku) || null,
      status: raw.status === 'inactive' ? 'inactive' : 'active',
      is_default: castBoolean(scalar('is_default')) === true,
      stock: castInteger(scalar('stock')),
      purchasing_price: castDecimal(scalar('purchasing_price')),
      sell_single: castBoolean(scalar('sell_single')) === true,
      selling_price: castDecimal(scalar('selling_price')),
      discounted_price: discountOrNull(castDecimal(scalar('discounted_price'))),
      sell_pack: castBoolean(scalar('sell_pack')) === true,
      pack_size: castInteger(scalar('pack_size')),
      pack_price: castDecimal(scalar('pack_price')),
      pack_discounted_price: discountOrNull(castDecimal(scalar('pack_discounted_price'))),
      discount_percent: parsePercent(scalar('discount_percent')),
      pack_discount_percent: parsePercent(scalar('pack_discount_percent')),
      pack_mode: raw.pack_mode === 'bulk' ? 'bulk' : 'pack',
      weight_grams: weightFrom(scalar('weight_grams')),
      pack_weight_grams: weightFrom(scalar('pack_weight_grams')),
      raw,
    });
  }
  return sizes;
}

/** Grams as sent (whole grams, 1 to 100 000): null when blank, NaN when not a weight. */
function weightFrom(value: string | number | boolean | null): number | null {
  const typed = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
  if (typed === '') return null;
  if (!/^\d+$/.test(typed)) return Number.NaN;
  const grams = Number(typed);
  return grams >= WEIGHT_LIMITS.minGrams && grams <= WEIGHT_LIMITS.maxGrams ? grams : Number.NaN;
}

/** Whether a sent number is a whole number of at least `min` (as typed, so "2.5" is not). */
function wholeAtLeast(value: unknown, min: number): boolean {
  const number = numericValue(value as ParamValue);
  return number !== undefined && Number.isInteger(number) && number >= min;
}

function price(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const number = numericValue(value as ParamValue);
  return number === undefined || Number.isNaN(number) ? Number.NaN : number;
}

/**
 * The problems with a single piece / pack configuration, as sentences for the admin (without the
 * size's name, which the caller puts in front): the same rules for a product without sizes and for
 * each size.
 */
export function sellingErrors(config: {
  sell_single: boolean | null;
  selling_price: unknown;
  discounted_price: unknown;
  sell_pack: boolean | null;
  pack_size: unknown;
  pack_price: unknown;
  pack_discounted_price: unknown;
  /** A percentage off instead of the discounted price (it then follows the price). */
  discount_percent?: number | null;
  pack_discount_percent?: number | null;
  /** 'bulk': the pack's columns are the minimum quantity and the price per piece. */
  pack_mode?: string | null;
}): string[] {
  const errors: string[] = [];
  if (config.sell_single !== true && config.sell_pack !== true) errors.push('choose at least one way to sell it: single pieces or packs');
  const single = price(config.selling_price);
  const singleDiscount = price(config.discounted_price);
  // An option that is switched off keeps its prices, unchecked, for when it's switched back on.
  if (config.sell_single === true) {
    if (single === undefined) errors.push('enter the single piece price');
    else if (!(single > 0)) errors.push('the single piece price must be more than 0');
    const percent = config.discount_percent ?? null;
    if (percent !== null) {
      const problem = percentProblem(percent, single !== undefined && single > 0 ? single : null);
      if (problem) errors.push(`the single piece % off ${problem}`);
    } else if (singleDiscount !== undefined && singleDiscount !== 0) {
      if (!(singleDiscount > 0)) errors.push('the single piece discounted price must be more than 0 (or empty for no discount)');
      else if (single !== undefined && single > 0 && !(singleDiscount < single)) {
        errors.push('the single piece discounted price must be less than the single piece price');
      }
    }
  }
  if (config.sell_pack === true) {
    const bulk = config.pack_mode === 'bulk';
    const what = bulk ? 'bulk' : 'pack';
    if (config.pack_size === null || config.pack_size === undefined || config.pack_size === '') {
      errors.push(bulk ? 'enter the bulk minimum quantity' : 'enter how many pieces are in a pack');
    } else if (!wholeAtLeast(config.pack_size, 2)) {
      errors.push(bulk ? 'the bulk minimum quantity must be a whole number of at least 2' : 'a pack must hold a whole number of at least 2 pieces');
    }
    const pack = price(config.pack_price);
    const packDiscount = price(config.pack_discounted_price);
    if (pack === undefined) errors.push(bulk ? 'enter the bulk price per piece' : 'enter the pack price');
    else if (!(pack > 0)) errors.push(`the ${what} price must be more than 0`);
    const packPercent = config.pack_discount_percent ?? null;
    if (packPercent !== null) {
      const problem = percentProblem(packPercent, pack !== undefined && pack > 0 ? pack : null);
      if (problem) errors.push(`the ${what} % off ${problem}`);
    } else if (packDiscount !== undefined && packDiscount !== 0) {
      if (!(packDiscount > 0)) errors.push(`the ${what} discounted price must be more than 0 (or empty for no discount)`);
      else if (pack !== undefined && pack > 0 && !(packDiscount < pack)) errors.push(`the ${what} discounted price must be less than the ${what} price`);
    }
  }
  return errors;
}

const capitalize = (sentence: string) => sentence.charAt(0).toUpperCase() + sentence.slice(1);

/**
 * Every problem with the sizes, as full sentences for the admin. Stock may be left empty when the
 * product doesn't track it (the caller fills it in).
 */
export function sizeConfigErrors(sizes: SizeInput[], { trackStock = true }: { trackStock?: boolean } = {}): string[] {
  const errors: string[] = [];
  if (sizes.length > MAX_SIZES) errors.push(`A product can have at most ${MAX_SIZES} sizes.`);
  const names = new Set<string>();
  const skus = new Set<string>();
  const ids = new Set<number>();
  sizes.forEach((size, index) => {
    const label = size.size_name ? `Size "${size.size_name}"` : `Size ${index + 1}`;
    if (!size.size_name) errors.push(`${label}: enter a name.`);
    const key = size.size_name.toLowerCase();
    if (size.size_name && names.has(key)) errors.push(`Two sizes are called "${size.size_name}". Give each size a different name.`);
    names.add(key);
    if (size.sku) {
      if (skus.has(size.sku.toLowerCase())) errors.push(`${label}: the SKU "${size.sku}" is used by another size.`);
      skus.add(size.sku.toLowerCase());
    }
    if (size.id !== null) {
      if (ids.has(size.id)) errors.push(`${label}: listed twice.`);
      ids.add(size.id);
    }
    if (size.raw.stock === undefined || size.raw.stock === null || size.raw.stock === '') {
      if (trackStock) errors.push(`${label}: enter the stock (0 or more pieces).`);
    } else if (!wholeAtLeast(size.raw.stock, 0)) errors.push(`${label}: the stock must be a whole number of 0 or more pieces.`);
    const cost = price(size.raw.purchasing_price);
    if (cost !== undefined && !(cost >= 0)) errors.push(`${label}: the cost per piece can't be negative.`);
    else if (cost !== undefined && tooManyCostDecimals(size.raw.purchasing_price as string | number)) {
      errors.push(`${label}: the cost per piece can have at most ${COST_DECIMALS} decimal places (like 4.66).`);
    }
    for (const problem of sellingErrors({ ...size, ...pick(size.raw) })) errors.push(`${label}: ${problem}.`);
    if (Number.isNaN(size.weight_grams)) errors.push(`${label}: the weight per piece must be a whole number of grams from 1 g to 100 kg.`);
    if (Number.isNaN(size.pack_weight_grams)) errors.push(`${label}: the pack weight must be a whole number of grams from 1 g to 100 kg.`);
  });
  return errors.map(capitalize);
}

/** The price fields as sent, so "abc" or "-5" is checked as typed. */
function pick(raw: Record<string, unknown>) {
  return {
    selling_price: raw.selling_price,
    discounted_price: raw.discounted_price,
    pack_size: raw.pack_size,
    pack_price: raw.pack_price,
    pack_discounted_price: raw.pack_discounted_price,
  };
}

/** The default size: the one marked, else the first active one, else the first. */
export function defaultSize(sizes: SizeInput[]): SizeInput | undefined {
  return sizes.find((size) => size.is_default) ?? sizes.find((size) => size.status === 'active') ?? sizes[0];
}

/** A discounted price: from the percentage when there is one (to the paisa), else as given. */
export function discountedFor(price: string | number | null, discounted: string | null, percent: number | null): string | null {
  if (percent === null || price === null || !(Number(price) > 0)) return discounted;
  return String(percentOffPrice(Number(price), percent));
}

/** The payload of sync_product_sizes: a percentage's discounted price worked out, the percentages always sent (null clears them). */
export function syncPayload(sizes: SizeInput[]) {
  const chosen = defaultSize(sizes);
  return sizes.map((original) => {
    const { raw, weight_grams, pack_weight_grams, ...size } = original;
    return {
      ...size,
      // Weights only when the form sent them (an older page leaves a size's weights as they are).
      ...('weight_grams' in raw && { weight_grams }),
      ...('pack_weight_grams' in raw && { pack_weight_grams }),
      discounted_price: discountedFor(size.selling_price, size.discounted_price, size.discount_percent),
      pack_discounted_price: discountedFor(size.pack_price, size.pack_discounted_price, size.pack_discount_percent),
      is_default: original === chosen,
    };
  });
}
