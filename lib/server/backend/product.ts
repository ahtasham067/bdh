import 'server-only';
import { COST_DECIMALS, tooManyCostDecimals } from '@/lib/decimal-places';
import { rubyRoundedDecimalString } from '@/lib/server/rails-compat/decimal';
import { parameterize } from '@/lib/server/rails-compat/parameterize';
import { check, db } from './data';
import { validateImage, type AttachmentChange } from './images';
import type { Params, ParamValue } from './http';
import { castBoolean, castDecimal, castInteger, castString, Errors, MESSAGES, numericValue } from './model';
import { parsePercent, percentProblem } from '@/lib/discount';
import { discountedFor, discountOrNull } from './size-config';
import { WEIGHT_LIMITS } from '@/lib/weight';

// The Product model as the Rails app defined it: attribute casting, validations in declaration
// order, and the slug callback. Plus the options added after the port (colors, single piece / pack
// selling), which keep their defaults unless a request sets them.

export interface ProductColor {
  name: string;
  /** `#RRGGBB`. */
  hex: string;
}

export interface ProductAttributes {
  category_id: number | null;
  name: string | null;
  description: string | null;
  stock: number | null;
  featured: boolean | null;
  selling_price: string | number | null;
  purchasing_price: string | number | null;
  discounted_price: string | number | null;
  base_price: string | number | null;
  track_stock_quantity: boolean | null;
  has_sizes: boolean | null;
  default_size_id: number | null;
  slug: string | null;
  /** null only while an unreadable `colors` param is being validated. */
  colors: ProductColor[] | null;
  sell_single: boolean | null;
  sell_pack: boolean | null;
  pack_size: number | null;
  pack_price: string | number | null;
  /** The pack's own discount (null or 0: none), independent of the single piece's. */
  pack_discounted_price: string | number | null;
  /** 'published' or 'draft': drafts are hidden from the storefront. */
  status: string | null;
  /** Whether the product page notes that the colors may vary slightly from the photos. */
  color_disclaimer: boolean | null;
  /** Whether the price moves often: listed in the Frequently Changing Rates List export (admins only). */
  rate_changes_frequently: boolean | null;
  /** The product's brand (added after the port); null: none. */
  brand_id: number | null;
  /** A discount as a percentage off (added after the port): the discounted price then follows it. */
  discount_percent: number | null;
  pack_discount_percent: number | null;
  /** How packs sell (added after the port): 'pack', a box of pack_size; 'bulk', pieces at pack_price each from pack_size up. */
  pack_mode: string | null;
  /** Grams per piece and per pack (added for delivery by weight); null: unknown. NaN while an invalid one is validated. */
  weight_grams: number | null;
  pack_weight_grams: number | null;
}

export const PRODUCT_ATTRIBUTES: ReadonlyArray<keyof ProductAttributes> = [
  'category_id',
  'name',
  'description',
  'stock',
  'featured',
  'selling_price',
  'purchasing_price',
  'discounted_price',
  'base_price',
  'track_stock_quantity',
  'has_sizes',
  'default_size_id',
  'slug',
  'colors',
  'sell_single',
  'sell_pack',
  'pack_size',
  'pack_price',
  'pack_discounted_price',
  'status',
  'color_disclaimer',
  'rate_changes_frequently',
  'brand_id',
  'discount_percent',
  'pack_discount_percent',
  'pack_mode',
  'weight_grams',
  'pack_weight_grams',
];

/** Column defaults of a new product (schema.rb). */
export const NEW_PRODUCT: ProductAttributes = {
  category_id: null,
  name: null,
  description: null,
  stock: 0,
  featured: false,
  selling_price: null,
  purchasing_price: null,
  discounted_price: null,
  base_price: null,
  track_stock_quantity: true,
  has_sizes: false,
  default_size_id: null,
  slug: null,
  colors: [],
  sell_single: true,
  sell_pack: false,
  pack_size: null,
  pack_price: null,
  pack_discounted_price: null,
  status: 'published',
  color_disclaimer: false,
  rate_changes_frequently: false,
  brand_id: null,
  discount_percent: null,
  pack_discount_percent: null,
  pack_mode: 'pack',
  weight_grams: null,
  pack_weight_grams: null,
};

/**
 * ProductsController#product_params, then the options. `colors` and `sizes` are JSON lists, as forms
 * can't nest them; the sizes are not product columns (see size-config.ts).
 */
export const PRODUCT_PARAMS = [
  'name',
  'selling_price',
  'discounted_price',
  'purchasing_price',
  'description',
  'stock',
  'featured',
  'category_id',
  'track_stock_quantity',
  'image_file',
  'has_sizes',
  'base_price',
  'colors',
  'sell_single',
  'sell_pack',
  'pack_size',
  'pack_price',
  'pack_discounted_price',
  'status',
  'sizes',
  'color_disclaimer',
  'rate_changes_frequently',
  'brand_id',
  'discount_percent',
  'pack_discount_percent',
  'pack_mode',
  'weight_grams',
  'pack_weight_grams',
] as const;

type Assignable = Exclude<(typeof PRODUCT_PARAMS)[number], 'image_file' | 'sizes'>;

const CASTS: Record<Assignable, (value: ParamValue | undefined) => unknown> = {
  name: castString,
  description: castString,
  selling_price: castDecimal,
  discounted_price: castDecimal,
  purchasing_price: castDecimal,
  base_price: castDecimal,
  stock: castInteger,
  category_id: castInteger,
  featured: castBoolean,
  track_stock_quantity: castBoolean,
  has_sizes: castBoolean,
  colors: castColors,
  sell_single: castBoolean,
  sell_pack: castBoolean,
  pack_size: castInteger,
  pack_price: castDecimal,
  pack_discounted_price: castDecimal,
  status: castString,
  color_disclaimer: castBoolean,
  rate_changes_frequently: castBoolean,
  brand_id: castInteger,
  discount_percent: (value) => parsePercent(value),
  pack_discount_percent: (value) => parsePercent(value),
  pack_mode: castString,
  weight_grams: castWeight,
  pack_weight_grams: castWeight,
};

/** Grams as the form sends them (whole grams, 1 to 100 000): null when blank, NaN when not a weight. */
export function castWeight(value: ParamValue | undefined): number | null {
  const typed = typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
  if (typed === '') return null;
  if (!/^\d+$/.test(typed)) return Number.NaN;
  const grams = Number(typed);
  return grams >= WEIGHT_LIMITS.minGrams && grams <= WEIGHT_LIMITS.maxGrams ? grams : Number.NaN;
}

const WEIGHT_ERROR = 'must be a whole number of grams from 1 to 100000';

export const PRODUCT_STATUSES = ['published', 'draft'] as const;

/** `[{"name": "Red", "hex": "#d32f2f"}]` → trimmed names and upper-case hex; null when it can't be read. */
export function castColors(value: ParamValue | undefined): ProductColor[] | null {
  if (typeof value !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = value.trim() === '' ? [] : JSON.parse(value);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const colors: ProductColor[] = [];
  for (const entry of parsed) {
    if (entry === null || typeof entry !== 'object') return null;
    const { name, hex } = entry as Record<string, unknown>;
    if (typeof name !== 'string' || typeof hex !== 'string') return null;
    colors.push({ name: name.trim(), hex: hex.trim().toUpperCase() });
  }
  return colors;
}

const MAX_COLORS = 20;
const MAX_COLOR_NAME = 30;
const HEX_COLOR = /^#[0-9A-F]{6}$/;

/** A product with assigned attributes; `raw` keeps what was assigned before type casting. */
export interface ProductDraft {
  attributes: ProductAttributes;
  raw: Partial<Record<keyof ProductAttributes, ParamValue>>;
}

export function assignProduct(current: ProductAttributes, permitted: Params): ProductDraft {
  const attributes = { ...current };
  const raw: ProductDraft['raw'] = {};
  for (const key of Object.keys(CASTS) as Assignable[]) {
    if (!(key in permitted)) continue;
    (attributes as Record<string, unknown>)[key] = CASTS[key](permitted[key]);
    raw[key] = permitted[key];
  }
  // A discounted price of 0 is no discount (it used to sell the product for 0).
  if ('discounted_price' in raw)
    attributes.discounted_price = discountOrNull(attributes.discounted_price === null ? null : String(attributes.discounted_price));
  if ('pack_discounted_price' in raw) {
    attributes.pack_discounted_price = discountOrNull(attributes.pack_discounted_price === null ? null : String(attributes.pack_discounted_price));
  }
  // A percentage off sets the discounted price (to the paisa); the database keeps it in step after.
  const percentOf = (value: number | null) => (value !== null && Number.isFinite(value) ? value : null);
  // The worked-out price replaces what was sent for it (the form sends it empty), for the checks too.
  if (percentOf(attributes.discount_percent) !== null) {
    attributes.discounted_price = discountedFor(
      attributes.selling_price,
      attributes.discounted_price === null ? null : String(attributes.discounted_price),
      attributes.discount_percent,
    );
    if ('discounted_price' in raw) raw.discounted_price = attributes.discounted_price;
  }
  if (percentOf(attributes.pack_discount_percent) !== null) {
    attributes.pack_discounted_price = discountedFor(
      attributes.pack_price,
      attributes.pack_discounted_price === null ? null : String(attributes.pack_discounted_price),
      attributes.pack_discount_percent,
    );
    if ('pack_discounted_price' in raw) raw.pack_discounted_price = attributes.pack_discounted_price;
  }
  // A product sold only in packs, sent without a single piece price, is listed at its pack price
  // (the column is required).
  if (attributes.sell_single === false && attributes.selling_price === null && attributes.pack_price !== null) {
    attributes.selling_price = attributes.pack_price;
    delete raw.selling_price;
  }
  // An empty color disclaimer param is off (the column is required).
  if ('color_disclaimer' in raw && attributes.color_disclaimer === null) attributes.color_disclaimer = false;
  // An empty pack mode is a pack (the column is required).
  if ('pack_mode' in raw && (attributes.pack_mode === null || attributes.pack_mode.trim() === '')) attributes.pack_mode = 'pack';
  // Likewise an empty "rate changes frequently" param.
  if ('rate_changes_frequently' in raw && attributes.rate_changes_frequently === null) attributes.rate_changes_frequently = false;
  // Stock is optional for a product that doesn't track it: left empty, it keeps its count (0 for a
  // new product). A product that tracks stock still needs one.
  if ('stock' in raw && attributes.stock === null && attributes.track_stock_quantity === false) {
    attributes.stock = current.stock ?? 0;
    delete raw.stock;
  }
  return { attributes, raw };
}

/** Numericality looks at the value as assigned, or the stored one when the attribute was not assigned. */
const beforeCast = (draft: ProductDraft, key: keyof ProductAttributes): ParamValue | undefined =>
  key in draft.raw ? draft.raw[key] : (draft.attributes[key] as ParamValue);

export async function productErrors(draft: ProductDraft, id: number | null, image: AttachmentChange = { kind: 'none' }): Promise<Errors> {
  const { attributes } = draft;
  const errors = new Errors();

  // belongs_to :category (a live one: an archived category takes no products)
  const category =
    attributes.category_id === null ? [] : check(await db().from('categories').select('id').eq('id', attributes.category_id).is('deleted_at', null).limit(1));
  if (!category || category.length === 0) errors.add('category', MESSAGES.required);
  // The brand is optional; one that is given must exist.
  if (attributes.brand_id !== null) {
    const brand = check(await db().from('brands').select('id').eq('id', attributes.brand_id).limit(1));
    if (!brand || brand.length === 0) errors.add('brand', 'must exist');
  }

  errors.presence('name', attributes.name);
  // A product sold only in packs has no single piece price (added after the port).
  if (attributes.sell_single !== false || attributes.selling_price !== null) {
    errors.presence('selling_price', attributes.selling_price);
    errors.numericality('selling_price', beforeCast(draft, 'selling_price'), { greaterThan: 0, scale: 2 });
  }
  errors.presence('purchasing_price', attributes.purchasing_price);
  errors.numericality('purchasing_price', beforeCast(draft, 'purchasing_price'), { greaterThanOrEqualTo: 0, scale: 2 });
  errors.presence('stock', attributes.stock);
  errors.numericality('stock', beforeCast(draft, 'stock'), { greaterThanOrEqualTo: 0 });
  if (attributes.track_stock_quantity !== true && attributes.track_stock_quantity !== false) {
    errors.add('track_stock_quantity', MESSAGES.inclusion);
  }
  if (attributes.discounted_price !== null) {
    errors.numericality('discounted_price', beforeCast(draft, 'discounted_price'), { greaterThanOrEqualTo: 0, scale: 2 });
  }
  // The slug is filled in before_save, after this check: a new product never collides (D-13).
  // Archived products keep their slugs, so a restore never collides either.
  if (attributes.slug !== null && attributes.slug.trim() !== '') {
    let query = db().from('products').select('id').eq('slug', attributes.slug);
    if (id !== null) query = query.neq('id', id);
    if ((check(await query.limit(1)) ?? []).length > 0) errors.add('slug', MESSAGES.taken);
  }
  validateImage(errors, 'image_file', image, ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']);
  return productOptionErrors(draft, errors);
}

/** Validations of what was added after the port: the colors, how the product is sold, its visibility. */
export function productOptionErrors(draft: ProductDraft, errors = new Errors()): Errors {
  const { colors, sell_single, sell_pack, pack_size, pack_price, pack_discounted_price, discounted_price, selling_price } = draft.attributes;
  if (colors === null) {
    errors.add('colors', 'must each have a name and a color');
  } else {
    if (colors.length > MAX_COLORS) errors.add('colors', `can't be more than ${MAX_COLORS}`);
    if (colors.some((color) => color.name === '' || color.name.length > MAX_COLOR_NAME || !HEX_COLOR.test(color.hex))) {
      errors.add('colors', `must each have a name (up to ${MAX_COLOR_NAME} characters) and a color`);
    }
    const names = colors.map((color) => color.name.toLowerCase());
    if (new Set(names).size !== names.length) errors.add('colors', 'must have different names');
  }

  // The cost per piece keeps 2 decimal places: a third is refused, not rounded away.
  const cost = draft.raw.purchasing_price;
  if ((typeof cost === 'string' || typeof cost === 'number') && tooManyCostDecimals(cost)) {
    errors.add('purchasing_price', `must have at most ${COST_DECIMALS} decimal places`);
  }

  if (!PRODUCT_STATUSES.includes(draft.attributes.status as (typeof PRODUCT_STATUSES)[number])) errors.add('status', MESSAGES.inclusion);
  // Weights (added for delivery by weight): optional, whole grams.
  if (Number.isNaN(draft.attributes.weight_grams)) errors.add('weight_grams', WEIGHT_ERROR);
  if (Number.isNaN(draft.attributes.pack_weight_grams)) errors.add('pack_weight_grams', WEIGHT_ERROR);
  if (sell_single !== true && sell_pack !== true) errors.add('base', 'Choose at least one way to sell this product: single pieces or packs');
  // A percentage off (added after the port): above 0, below 100, enough to lower the price.
  const { discount_percent, pack_discount_percent } = draft.attributes;
  if ('discount_percent' in draft.raw || 'selling_price' in draft.raw) {
    const problem = percentProblem(discount_percent, selling_price === null ? null : Number(selling_price));
    if (problem) errors.add('discount_percent', problem);
  }
  const bulk = draft.attributes.pack_mode === 'bulk';
  if (draft.attributes.pack_mode !== 'pack' && !bulk) errors.add('pack_mode', 'must be pack or bulk');
  // Bulk reuses the pack's columns: the minimum quantity and the price per piece.
  const packWords = bulk
    ? { size: 'bulk_minimum_quantity', price: 'bulk_price', discount: 'bulk_discounted_price', percent: 'bulk_discount_percent', priceName: 'the bulk price' }
    : { size: 'pack_size', price: 'pack_price', discount: 'pack_discounted_price', percent: 'pack_discount_percent', priceName: 'the pack price' };
  if (sell_pack === true && ('pack_discount_percent' in draft.raw || 'pack_price' in draft.raw)) {
    const problem = percentProblem(pack_discount_percent, pack_price === null ? null : Number(pack_price));
    if (problem) errors.add(packWords.percent, problem);
  }
  // A discount must lower the price; checked when either is being set, so older data can still be edited.
  if (discount_percent === null && discounted_price !== null && ('discounted_price' in draft.raw || 'selling_price' in draft.raw)) {
    const discount = Number(discounted_price);
    if (Number.isFinite(discount) && discount < 0) errors.add('discounted_price', MESSAGES.greaterThanOrEqualTo(0));
    else if (selling_price !== null && Number.isFinite(discount) && !(discount < Number(selling_price))) {
      errors.add('discounted_price', 'must be less than the selling price');
    }
  }
  if (sell_pack === true) {
    errors.presence(packWords.size, pack_size);
    if (pack_size !== null) {
      const raw = numericValue(beforeCast(draft, 'pack_size'));
      if (raw !== undefined && !Number.isInteger(raw)) errors.add(packWords.size, 'must be a whole number');
      errors.numericality(packWords.size, beforeCast(draft, 'pack_size'), { greaterThan: 1 });
    }
    errors.presence(packWords.price, pack_price);
    if (pack_price !== null) errors.numericality(packWords.price, beforeCast(draft, 'pack_price'), { greaterThan: 0, scale: 2 });
    if (pack_discount_percent === null && pack_discounted_price !== null && ('pack_discounted_price' in draft.raw || 'pack_price' in draft.raw)) {
      const discount = Number(pack_discounted_price);
      if (Number.isFinite(discount) && discount < 0) errors.add(packWords.discount, MESSAGES.greaterThanOrEqualTo(0));
      else if (pack_price !== null && Number.isFinite(discount) && !(discount < Number(pack_price))) {
        errors.add(packWords.discount, `must be less than ${packWords.priceName}`);
      }
    }
  }
  return errors;
}

/** before_save :generate_slug, if: slug.blank? */
export function withSlug(attributes: ProductAttributes): ProductAttributes {
  const blank = attributes.slug === null || attributes.slug.trim() === '';
  return blank ? { ...attributes, slug: parameterize(attributes.name ?? '') } : attributes;
}

const decimalValue = (value: string | number | null) => (value === null ? null : Number(rubyRoundedDecimalString(value, 2)));

/** Attributes whose stored value would change (Active Record only writes dirty attributes). */
export function changedAttributes(current: ProductAttributes, next: ProductAttributes): Partial<ProductAttributes> {
  const changes: Partial<ProductAttributes> = {};
  for (const key of PRODUCT_ATTRIBUTES) {
    const before = current[key];
    const after = next[key];
    const decimal =
      key === 'selling_price' ||
      key === 'purchasing_price' ||
      key === 'discounted_price' ||
      key === 'base_price' ||
      key === 'pack_price' ||
      key === 'pack_discounted_price' ||
      key === 'discount_percent' ||
      key === 'pack_discount_percent';
    const same = decimal
      ? decimalValue(before as string | number | null) === decimalValue(after as string | number | null)
      : key === 'colors'
        ? JSON.stringify(before) === JSON.stringify(after)
        : before === after;
    if (!same) (changes as Record<string, unknown>)[key] = after;
  }
  return changes;
}

/** The current attributes of a stored product row. */
export function productAttributes(
  row: Omit<ProductAttributes, 'weight_grams' | 'pack_weight_grams'> & Partial<Pick<ProductAttributes, 'weight_grams' | 'pack_weight_grams'>>,
): ProductAttributes {
  const attributes = Object.fromEntries(PRODUCT_ATTRIBUTES.map((key) => [key, row[key] ?? null])) as unknown as ProductAttributes;
  // numeric columns may come back as text: the percentages are numbers here.
  for (const key of ['discount_percent', 'pack_discount_percent'] as const) {
    if (attributes[key] !== null) attributes[key] = Number(attributes[key]);
  }
  return attributes;
}
