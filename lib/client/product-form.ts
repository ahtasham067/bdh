// The admin product form's state and rules: one "Sizes & pricing" section where a product without
// sizes has its stock and single piece / pack prices, and a product with sizes has them per size.
// The checks mirror the server's (lib/server/backend/size-config.ts) so most mistakes are caught
// before saving; the server checks everything again.

import { formatCurrency } from '@/lib/currency';
import { COST_DECIMALS, tooManyCostDecimals } from '@/lib/decimal-places';
import { parsePercent, percentOffPrice, percentProblem } from '@/lib/discount';
import { draftGrams, draftGramsParam, EMPTY_WEIGHT, weightInputFrom, type WeightDraft } from '@/lib/weight';

type Decimal = number | string | null | undefined;

/** How a product or size is sold: single pieces and/or packs, each with its price and discount. */
export interface SellingDraft {
  sellSingle: boolean;
  price: string;
  discount: string;
  /** The single piece discount as a discounted price (flat) or a percentage off (added after the port). */
  discountMode: DiscountMode;
  discountPercent: string;
  sellPack: boolean;
  /** Pack: a box of packSize pieces at packPrice. Bulk: pieces at packPrice each, from packSize up. */
  packMode: PackMode;
  packSize: string;
  packPrice: string;
  packDiscount: string;
  packDiscountMode: DiscountMode;
  packDiscountPercent: string;
  /** Weights for delivery (added with courier delivery): one piece's, and one pack's (empty: its pieces'). */
  weight: WeightDraft;
  packWeight: WeightDraft;
}

export type PackMode = 'pack' | 'bulk';

export type DiscountMode = 'price' | 'percent';

export interface SizeDraft extends SellingDraft {
  /** A stable key for the list (sizes can be reordered before they have ids). */
  key: string;
  id: number | null;
  name: string;
  /**
   * The size's code and SKU as stored. The form no longer edits them: they are sent back unchanged
   * (the code defaults to the name), so a save never loses them.
   */
  code: string;
  sku: string;
  active: boolean;
  isDefault: boolean;
  stock: string;
  cost: string;
}

export interface ProductFormState {
  name: string;
  categoryId: string;
  /** The brand's id, '' for none (added after the port). */
  brandId: string;
  description: string;
  status: 'published' | 'draft';
  /** Shown in the home page's featured rail. */
  featured: boolean;
  /** Listed in the Frequently Changing Rates List export; never changes a price by itself. */
  rateChangesFrequently: boolean;
  trackStock: boolean;
  colors: { name: string; hex: string }[];
  /** With colors: the product page notes that the colors may vary slightly from the photos. */
  colorDisclaimer: boolean;
  hasSizes: boolean;
  /** Without sizes: the product's own stock, cost and selling. */
  stock: string;
  cost: string;
  selling: SellingDraft;
  sizes: SizeDraft[];
}

export const EMPTY_SELLING: SellingDraft = {
  sellSingle: true,
  price: '',
  discount: '',
  discountMode: 'price',
  discountPercent: '',
  sellPack: false,
  packMode: 'pack',
  packSize: '',
  packPrice: '',
  packDiscount: '',
  packDiscountMode: 'price',
  packDiscountPercent: '',
  weight: EMPTY_WEIGHT,
  packWeight: EMPTY_WEIGHT,
};

let keys = 0;
const nextKey = () => `size-${Date.now().toString(36)}-${(keys += 1)}`;

export function newSize(isDefault = false): SizeDraft {
  return { ...EMPTY_SELLING, key: nextKey(), id: null, name: '', code: '', sku: '', active: true, isDefault, stock: '', cost: '' };
}

export function emptyProductForm(categoryId = ''): ProductFormState {
  return {
    name: '',
    categoryId,
    brandId: '',
    description: '',
    status: 'published',
    featured: false,
    rateChangesFrequently: false,
    trackStock: true,
    colors: [],
    colorDisclaimer: false,
    hasSizes: false,
    stock: '',
    cost: '',
    selling: { ...EMPTY_SELLING },
    sizes: [],
  };
}

const text = (value: Decimal) => (value === null || value === undefined || value === '' ? '' : String(Number(value)));
/** A cost as the admin typed it: whole rupees as they are, otherwise its 2 decimal places (12.50). */
const costText = (value: Decimal) => {
  const shown = text(value);
  return shown === '' || Number.isInteger(Number(shown)) ? shown : Number(shown).toFixed(COST_DECIMALS);
};

interface SellingJson {
  sellingPrice?: Decimal;
  discountedPrice?: Decimal;
  hasDiscount?: boolean;
  sellSingle?: boolean;
  sellPack?: boolean;
  packSize?: number | null;
  packPrice?: Decimal;
  packSellingPrice?: Decimal;
  packHasDiscount?: boolean;
  /** Only for bulk. */
  packMode?: 'bulk';
  /** Sent to admins only, and only when the discount is a percentage. */
  discountPercent?: number;
  packDiscountPercent?: number;
  /** Sent to editors only, and only when set (grams). */
  weightGrams?: number;
  packWeightGrams?: number;
}

/** Selling as the API sends it; a discount is loaded only when it really is one. */
function sellingFrom(json: SellingJson): SellingDraft {
  return {
    sellSingle: json.sellSingle !== false,
    price: text(json.sellingPrice),
    discount: json.hasDiscount ? text(json.discountedPrice) : '',
    discountMode: json.discountPercent ? 'percent' : 'price',
    discountPercent: json.discountPercent ? String(json.discountPercent) : '',
    sellPack: json.sellPack === true,
    packMode: json.packMode === 'bulk' ? 'bulk' : 'pack',
    packSize: json.packSize ? String(json.packSize) : '',
    packPrice: text(json.packSellingPrice ?? json.packPrice),
    packDiscount: json.packHasDiscount ? text(json.packPrice) : '',
    packDiscountMode: json.packDiscountPercent ? 'percent' : 'price',
    packDiscountPercent: json.packDiscountPercent ? String(json.packDiscountPercent) : '',
    weight: weightInputFrom(json.weightGrams),
    packWeight: weightInputFrom(json.packWeightGrams),
  };
}

export interface ProductFormJson extends SellingJson {
  name: string;
  categoryId?: number | null;
  category?: string | null;
  /** Only on a product that has a brand. */
  brand?: { id: number; name: string; slug: string } | null;
  description?: string | null;
  status?: string;
  featured?: boolean;
  /** Sent to admins only, and only when it is on. */
  rateChangesFrequently?: boolean;
  trackStockQuantity?: boolean;
  colors?: { name: string; hex: string }[];
  colorDisclaimer?: boolean;
  stock?: number | null;
  purchasingPrice?: Decimal;
  sizes?: (SellingJson & {
    id: number;
    sizeName: string;
    sizeCode?: string | null;
    sku?: string | null;
    status?: string | null;
    isDefault?: boolean;
    stock?: number | null;
    purchasingPrice?: Decimal;
  })[];
}

/** The form for a product as `GET /api/products/:id?include_sizes=all` sends it. */
export function formFromProduct(product: ProductFormJson, categoryId: string): ProductFormState {
  const sizes = (product.sizes ?? []).map((size): SizeDraft => ({
    ...sellingFrom(size),
    key: nextKey(),
    id: size.id,
    name: size.sizeName ?? '',
    code: size.sizeCode && size.sizeCode !== size.sizeName ? size.sizeCode : '',
    sku: size.sku ?? '',
    active: size.status !== 'inactive',
    isDefault: Boolean(size.isDefault),
    stock: String(size.stock ?? 0),
    cost: costText(size.purchasingPrice),
  }));
  if (sizes.length > 0 && !sizes.some((size) => size.isDefault)) sizes[0].isDefault = true;
  return {
    name: product.name ?? '',
    categoryId,
    brandId: product.brand ? String(product.brand.id) : '',
    description: product.description ?? '',
    status: product.status === 'draft' ? 'draft' : 'published',
    featured: product.featured === true,
    rateChangesFrequently: product.rateChangesFrequently === true,
    trackStock: product.trackStockQuantity !== false,
    colors: (product.colors ?? []).map(({ name, hex }) => ({ name, hex })),
    colorDisclaimer: product.colorDisclaimer === true,
    hasSizes: sizes.length > 0,
    stock: String(product.stock ?? 0),
    cost: costText(product.purchasingPrice),
    selling: sellingFrom(product),
    sizes,
  };
}

// --- Checks -----------------------------------------------------------------------------------------

const isBlank = (value: string) => value.trim() === '';
const amount = (value: string) => Number(value.replace(/,/g, '').trim());

/** The problems with a selling configuration (the server's sentences, lower case). */
export function sellingProblems(selling: SellingDraft): string[] {
  const problems: string[] = [];
  if (!selling.sellSingle && !selling.sellPack) problems.push('choose at least one way to sell it: single pieces or packs');
  if (Number.isNaN(draftGrams(selling.weight))) problems.push('enter the weight per piece from 1 g to 100 kg (whole grams, or kg with up to 3 decimals)');
  if (selling.sellPack && Number.isNaN(draftGrams(selling.packWeight))) {
    problems.push('enter the pack weight from 1 g to 100 kg (whole grams, or kg with up to 3 decimals)');
  }
  if (selling.sellSingle) {
    if (isBlank(selling.price)) problems.push('enter the single piece price');
    else if (!(amount(selling.price) > 0)) problems.push('the single piece price must be more than 0');
    if (selling.discountMode === 'percent') {
      const problem = percentProblem(parsePercent(selling.discountPercent), amount(selling.price) > 0 ? amount(selling.price) : null);
      if (problem) problems.push(`the single piece % off ${problem}`);
    } else if (!isBlank(selling.discount) && amount(selling.discount) !== 0) {
      if (!(amount(selling.discount) > 0)) problems.push('the single piece discounted price must be more than 0 (or empty for no discount)');
      else if (amount(selling.price) > 0 && !(amount(selling.discount) < amount(selling.price))) {
        problems.push('the single piece discounted price must be less than the single piece price');
      }
    }
  }
  if (selling.sellPack) {
    // The server's sentences (lib/server/backend/size-config.ts), for packs and for bulk.
    const bulk = selling.packMode === 'bulk';
    const what = bulk ? 'bulk' : 'pack';
    if (isBlank(selling.packSize)) problems.push(bulk ? 'enter the bulk minimum quantity' : 'enter how many pieces are in a pack');
    else if (!(Number.isInteger(amount(selling.packSize)) && amount(selling.packSize) >= 2)) {
      problems.push(bulk ? 'the bulk minimum quantity must be a whole number of at least 2' : 'a pack must hold a whole number of at least 2 pieces');
    }
    if (isBlank(selling.packPrice)) problems.push(bulk ? 'enter the bulk price per piece' : 'enter the pack price');
    else if (!(amount(selling.packPrice) > 0)) problems.push(`the ${what} price must be more than 0`);
    if (selling.packDiscountMode === 'percent') {
      const problem = percentProblem(parsePercent(selling.packDiscountPercent), amount(selling.packPrice) > 0 ? amount(selling.packPrice) : null);
      if (problem) problems.push(`the ${what} % off ${problem}`);
    } else if (!isBlank(selling.packDiscount) && amount(selling.packDiscount) !== 0) {
      if (!(amount(selling.packDiscount) > 0)) problems.push(`the ${what} discounted price must be more than 0 (or empty for no discount)`);
      else if (amount(selling.packPrice) > 0 && !(amount(selling.packDiscount) < amount(selling.packPrice))) {
        problems.push(`the ${what} discounted price must be less than the ${what} price`);
      }
    }
  }
  return problems;
}

const capitalize = (sentence: string) => sentence.charAt(0).toUpperCase() + sentence.slice(1);

/** Stock may be left empty when it isn't tracked: the product keeps its count (a new one has 0). */
function stockProblem(stock: string, trackStock: boolean): string | null {
  if (isBlank(stock)) return trackStock ? 'enter the stock (0 or more pieces)' : null;
  return Number.isInteger(amount(stock)) && amount(stock) >= 0 ? null : 'the stock must be a whole number of 0 or more pieces';
}

function costProblem(cost: string): string | null {
  if (isBlank(cost)) return null;
  if (!(amount(cost) >= 0)) return "the cost per piece can't be negative";
  return tooManyCostDecimals(cost) ? `the cost per piece can have at most ${COST_DECIMALS} decimal places (like 4.66)` : null;
}

/** A size's label in messages: its name, else its place in the list. */
export function sizeLabel(size: SizeDraft, index: number): string {
  return size.name.trim() ? `Size "${size.name.trim()}"` : `Size ${index + 1}`;
}

/**
 * A size's stock and prices on one line, for its collapsed card:
 * "15 pieces · single ₨18 (was ₨20) · pack of 10 ₨180". Entries not filled in yet are left out.
 */
export function stockAndPricesSummary(draft: SellingDraft & { stock: string }, trackStock: boolean): string {
  const money = (value: string) => (Number.isFinite(amount(value)) ? formatCurrency(amount(value)) : value.trim());
  const priced = (price: string, discount: string) => (!isBlank(discount) && amount(discount) > 0 ? `${money(discount)} (was ${money(price)})` : money(price));
  const parts: string[] = [];
  if (trackStock && !isBlank(draft.stock)) parts.push(`${draft.stock.trim()} ${amount(draft.stock) === 1 ? 'piece' : 'pieces'}`);
  if (draft.sellSingle && !isBlank(draft.price))
    parts.push(`single ${priced(draft.price, effectiveDiscount(draft.price, draft.discount, draft.discountMode, draft.discountPercent))}`);
  if (draft.sellPack && !isBlank(draft.packSize) && !isBlank(draft.packPrice)) {
    const packPriced = priced(draft.packPrice, effectiveDiscount(draft.packPrice, draft.packDiscount, draft.packDiscountMode, draft.packDiscountPercent));
    parts.push(draft.packMode === 'bulk' ? `bulk ${draft.packSize.trim()}+ ${packPriced} each` : `pack of ${draft.packSize.trim()} ${packPriced}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Not set up yet';
}

/**
 * The discounted price a discount gives, as text: the typed one, or the price less the percentage
 * (to the paisa, as the server works it out); '' for none or while the numbers are incomplete.
 */
export function effectiveDiscount(price: string, discount: string, mode: DiscountMode, percentText: string): string {
  if (mode === 'price') return discount;
  const percent = parsePercent(percentText);
  const base = amount(price);
  if (percent === null || percentProblem(percent, base > 0 ? base : null) || !(base > 0)) return '';
  return String(percentOffPrice(base, percent));
}

/** Every problem with the form, as sentences; the keys of the sizes that have one. */
export function productFormProblems(form: ProductFormState): { messages: string[]; sizeKeys: Set<string> } {
  const messages: string[] = [];
  const sizeKeys = new Set<string>();
  if (isBlank(form.name)) messages.push('Enter the product name.');
  if (!form.categoryId) messages.push('Choose a category.');
  if (form.colors.some((color) => isBlank(color.name))) messages.push('Each color needs a name.');
  const colorNames = form.colors.map((color) => color.name.trim().toLowerCase()).filter(Boolean);
  if (new Set(colorNames).size !== colorNames.length) messages.push('Two colors have the same name. Give each color a different name.');

  if (!form.hasSizes) {
    for (const problem of [stockProblem(form.stock, form.trackStock), costProblem(form.cost), ...sellingProblems(form.selling)]) {
      if (problem) messages.push(`${capitalize(problem)}.`);
    }
    return { messages, sizeKeys };
  }

  if (form.sizes.length === 0) messages.push('Add at least one size, or switch "Comes in sizes" off.');
  const names = new Set<string>();
  form.sizes.forEach((size, index) => {
    const label = sizeLabel(size, index);
    const problems: string[] = [];
    if (isBlank(size.name)) problems.push('enter a name');
    const name = size.name.trim().toLowerCase();
    if (name && names.has(name)) problems.push('another size has the same name');
    names.add(name);
    for (const problem of [stockProblem(size.stock, form.trackStock), costProblem(size.cost), ...sellingProblems(size)]) if (problem) problems.push(problem);
    if (problems.length > 0) sizeKeys.add(size.key);
    for (const problem of problems) messages.push(`${label}: ${problem}.`);
  });
  if (form.sizes.length > 0 && !form.sizes.some((size) => size.active)) messages.push('At least one size must be active, or customers can’t buy the product.');
  return { messages, sizeKeys };
}

// --- Saving -----------------------------------------------------------------------------------------

const number = (value: string) => value.replace(/,/g, '').trim();

/** The sizes as the API takes them (`product[sizes]`, a JSON list; its order is the display order). */
export function sizesPayload(sizes: SizeDraft[]) {
  return sizes.map((size) => ({
    id: size.id,
    size_name: size.name.trim(),
    size_code: size.code.trim() || size.name.trim(),
    sku: size.sku.trim(),
    status: size.active ? 'active' : 'inactive',
    is_default: size.isDefault,
    stock: number(size.stock),
    purchasing_price: number(size.cost),
    sell_single: size.sellSingle,
    selling_price: number(size.price),
    // A percentage off is sent as such (the server works out the price); a flat discount as its price.
    discounted_price: size.discountMode === 'percent' ? '' : number(size.discount),
    discount_percent: size.discountMode === 'percent' ? number(size.discountPercent) : '',
    sell_pack: size.sellPack,
    pack_mode: size.packMode,
    pack_size: number(size.packSize),
    pack_price: number(size.packPrice),
    pack_discounted_price: size.packDiscountMode === 'percent' ? '' : number(size.packDiscount),
    pack_discount_percent: size.packDiscountMode === 'percent' ? number(size.packDiscountPercent) : '',
    weight_grams: draftGramsParam(size.weight),
    pack_weight_grams: draftGramsParam(size.packWeight),
  }));
}

/** The default size: the one marked, else the first active one, else the first. */
export function defaultSize(sizes: SizeDraft[]): SizeDraft | undefined {
  return sizes.find((size) => size.isDefault) ?? sizes.find((size) => size.active) ?? sizes[0];
}

/** The product form fields (`product[...]`), everything but the image. */
export function productFormFields(form: ProductFormState): [string, string][] {
  const fields: [string, string][] = [
    ['product[name]', form.name.trim()],
    ['product[category_id]', form.categoryId],
    ['product[brand_id]', form.brandId],
    ['product[description]', form.description],
    ['product[status]', form.status],
    ['product[featured]', String(form.featured)],
    ['product[rate_changes_frequently]', String(form.rateChangesFrequently)],
    ['product[track_stock_quantity]', String(form.trackStock)],
    ['product[colors]', JSON.stringify(form.colors.map(({ name, hex }) => ({ name: name.trim(), hex })))],
    // Only a product with colors can show the color disclaimer.
    ['product[color_disclaimer]', String(form.colors.length > 0 && form.colorDisclaimer)],
  ];
  if (form.hasSizes) {
    // The server prices the product by its default size; these keep the product row complete.
    const main = defaultSize(form.sizes);
    const total = form.sizes.reduce((sum, size) => sum + (Number(number(size.stock)) || 0), 0);
    fields.push(
      ['product[selling_price]', main ? number(main.sellSingle ? main.price : main.packPrice) : ''],
      ['product[purchasing_price]', number(main?.cost ?? '') || '0'],
      ['product[stock]', String(total)],
      ['product[sizes]', JSON.stringify(sizesPayload(form.sizes))],
    );
    return fields;
  }
  const selling = form.selling;
  fields.push(
    ['product[stock]', number(form.stock)],
    ['product[purchasing_price]', number(form.cost) || '0'],
    ['product[sell_single]', String(selling.sellSingle)],
    ['product[selling_price]', number(selling.price)],
    ['product[discounted_price]', selling.discountMode === 'percent' ? '' : number(selling.discount)],
    ['product[discount_percent]', selling.discountMode === 'percent' ? number(selling.discountPercent) : ''],
    ['product[sell_pack]', String(selling.sellPack)],
    ['product[pack_mode]', selling.packMode],
    ['product[pack_size]', number(selling.packSize)],
    ['product[pack_price]', number(selling.packPrice)],
    ['product[pack_discounted_price]', selling.packDiscountMode === 'percent' ? '' : number(selling.packDiscount)],
    ['product[pack_discount_percent]', selling.packDiscountMode === 'percent' ? number(selling.packDiscountPercent) : ''],
    ['product[weight_grams]', draftGramsParam(selling.weight)],
    ['product[pack_weight_grams]', draftGramsParam(selling.packWeight)],
    // No sizes (any it had are removed).
    ['product[sizes]', '[]'],
  );
  return fields;
}
