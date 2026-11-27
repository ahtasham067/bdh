import 'server-only';
import { WEIGHT_LIMITS } from '@/lib/weight';
import { parsePercent, percentOffPrice } from '@/lib/discount';
import { COST_DECIMALS } from '@/lib/decimal-places';
import { normalizeLineBreaks } from '@/lib/description';
import { parameterize } from '@/lib/server/rails-compat/parameterize';
import type { ProductRow, SizeRow } from './serializers';
import { sellingErrors } from './size-config';

// The product workbook: one row per variant (a product without sizes is one row, a product with
// sizes one row per size), holding everything needed to edit a product in Excel and import it back.
// Import is planned here in full (read, check, group, compare with what is stored); the caller then
// applies the plan in one transaction, or reports every error and changes nothing.
//
// A row updates the product of its Product ID, or, without one, the product of the same name (case
// and extra spaces aside); a name no product has adds a product, and a name several products share is
// an error. On a row that updates a product, an empty cell keeps what is stored, except the
// discounted prices: empty is no discount.
//
// Pictures: the export shows each product's picture in the Picture column, its link in Image URL and
// "No" in Image Changed. The import changes a picture only where Image Changed is Yes, to the one at
// the Image URL link (uploaded by the controller before anything is written); it never removes one.

export const COLUMNS = [
  { key: 'product_id', header: 'Product ID', width: 11 },
  { key: 'name', header: 'Product Name', width: 28 },
  { key: 'category', header: 'Category', width: 18 },
  // The product's brand, by name; optional on import (older files lack it), empty keeps the stored one.
  { key: 'brand', header: 'Brand', width: 16 },
  { key: 'description', header: 'Description', width: 36 },
  { key: 'status', header: 'Status', width: 11 },
  { key: 'featured', header: 'Featured', width: 10 },
  // Marks the product for the Frequently Changing Rates List; optional on import (older files lack it).
  { key: 'rate_changes', header: 'Rate Changes Frequently', width: 14 },
  { key: 'track_stock', header: 'Track Stock', width: 12 },
  { key: 'colors', header: 'Colors', width: 26 },
  { key: 'image', header: 'Image URL', width: 30 },
  { key: 'image_changed', header: 'Image Changed', width: 14 },
  // For viewing only: the export puts the product's picture in it; the import ignores it.
  { key: 'picture', header: 'Picture', width: 23 },
  { key: 'cost', header: 'Cost Per Piece', width: 14 },
  { key: 'size_id', header: 'Size ID', width: 9 },
  { key: 'size_name', header: 'Size Name', width: 14 },
  { key: 'size_code', header: 'Size Code', width: 11 },
  { key: 'sku', header: 'SKU', width: 14 },
  { key: 'size_active', header: 'Size Active', width: 11 },
  { key: 'default_size', header: 'Default Size', width: 12 },
  { key: 'stock', header: 'Stock', width: 9 },
  { key: 'single', header: 'Single Piece', width: 12 },
  { key: 'single_price', header: 'Single Price', width: 12 },
  { key: 'single_discount', header: 'Single Discounted Price', width: 22 },
  // A discount as a percentage off (added after the port); optional on import (older files lack it).
  { key: 'single_discount_pct', header: 'Single Discount %', width: 16 },
  { key: 'pack', header: 'Pack', width: 8 },
  // How the packs sell (added after the port): Pack, or Bulk; optional on import (older files lack it).
  { key: 'pack_mode', header: 'Pack Or Bulk', width: 13 },
  { key: 'pack_size', header: 'Pieces Per Pack', width: 15 },
  { key: 'pack_price', header: 'Pack Price', width: 11 },
  { key: 'pack_discount', header: 'Pack Discounted Price', width: 21 },
  { key: 'pack_discount_pct', header: 'Pack Discount %', width: 15 },
  // Weights in whole grams for delivery charges (added with courier delivery); optional on import (older
  // files lack them), an empty cell keeps the stored weight.
  { key: 'weight', header: 'Weight (g)', width: 11 },
  { key: 'pack_weight', header: 'Pack Weight (g)', width: 15 },
] as const;

export type ColumnKey = (typeof COLUMNS)[number]['key'];
export type SheetRow = Partial<Record<ColumnKey, string | number | null>>;

const REQUIRED: ColumnKey[] = ['product_id', 'name', 'category', 'stock', 'single', 'single_price', 'pack', 'pack_size', 'pack_price'];

export const INSTRUCTIONS = [
  'How to update products with this file',
  '',
  'One row per product, or one row per size for a product with sizes. Keep the Product ID and Size ID columns as they are: they tell the import which product and size a row updates, so nothing is created twice.',
  'Change any other value: stock, prices, discounts, pieces per pack, names, category, colors, status. Then import the file on the Import / Export page.',
  "A row without Product ID updates the product with the same name (capital letters and extra spaces don't matter), or adds a new product when no product has that name. If two products share the name, put the Product ID of the one to update in the row.",
  'To add a size to a product, add a row with its Product ID (or name) and a new Size Name, and leave Size ID empty.',
  'An empty cell keeps the current value of a product or size, except the discounted prices: empty means no discount. To clear a description, colors or a SKU, use the product form.',
  'Stock is the number of pieces. A pack uses "Pieces Per Pack" pieces of it. Stock may be left empty when Track Stock is No (a new product then starts at 0).',
  'Cost Per Piece can have up to 2 decimal places, e.g. 4.66.',
  'Yes / No columns: Featured, Rate Changes Frequently, Track Stock, Size Active, Default Size, Single Piece, Pack.',
  "Brand: the name of a brand from Catalog → Brands (capital letters don't matter). An empty cell keeps the product's brand; to remove a brand, use the product form.",
  'Rate Changes Frequently: Yes puts the product in the Frequently Changing Rates List (downloaded on the Import / Export page), to update its prices quickly. It never changes a price by itself.',
  'A discounted price must be lower than its price; leave it empty (or 0) for no discount.',
  'Pack Or Bulk: Pack sells a box of "Pieces Per Pack" pieces at "Pack Price". Bulk sells single pieces at "Pack Price" each, from a minimum of "Pieces Per Pack" pieces (customers may order any number above it). An empty cell keeps how the product sells now.',
  'Single Discount % and Pack Discount %: a discount as a percentage off (e.g. 10 or 12.5). The discounted price is then worked out from it, to the paisa (e.g. 7.60), and follows the price when it changes. Leave it empty to use the discounted price column instead (or no discount).',
  'Weight (g) and Pack Weight (g): whole grams (1 kg = 1000 g), used for delivery charges. Weight is one piece (single pieces and bulk); Pack Weight one boxed pack (empty: its pieces at the Weight). An empty cell keeps the stored weight. A product without a weight is counted at the default weight (Store → Delivery charges).',
  'Colors: a name and a hex code each, separated by semicolons, e.g. "Red #D32F2F; Blue #1565C0".',
  "Pictures: the Picture column shows each product's picture (for viewing only) and Image URL holds its link. A product has one picture.",
  'To replace a picture, put the link to the new one in Image URL (a JPG, PNG, GIF or WebP picture on the web, starting with https://) and set Image Changed to Yes. With Image Changed No or empty, the picture stays as it is, whatever Image URL says. A new product row takes the picture in Image URL when Image Changed is Yes.',
  'An empty Image URL never removes a picture: to remove one, use the product form.',
  'Descriptions: start a line with "•" or "-" to show it as a bullet point on the website (Alt+Enter starts a new line inside a cell).',
  'If any row has a problem, nothing is imported and every problem is listed by row number.',
];

/** The "How to use" sheet of the Frequently Changing Rates List: what the list is, then the usual help. */
export const RATES_LIST_INSTRUCTIONS = [
  'Frequently Changing Rates List',
  '',
  'The products marked “Rate changes frequently” (in the product form, or Rate Changes Frequently = Yes in a product file), from every category. Update their prices in this file and import it on the Import / Export page, like any product file.',
  '',
  ...INSTRUCTIONS.slice(2),
];

/** The query value of the Frequently Changing Rates List export (`GET /products/export?list=…`). */
export const FREQUENT_RATES_LIST = 'frequent-rates';

/** A category's part of an export's file name, as it always was: lower case, other characters as "-". */
const fileSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/**
 * The export's file name: every product, one category (as before), two or three joined with "+", or
 * just how many categories beyond that.
 */
export function exportFileName(categoryNames: string[], date: string): string {
  if (categoryNames.length === 0) return `products_${date}.xlsx`;
  if (categoryNames.length <= 3) return `products_${categoryNames.map(fileSlug).join('+')}_${date}.xlsx`;
  return `products_${categoryNames.length}-categories_${date}.xlsx`;
}

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');
const amount = (value: string | number | null | undefined) => (value === null || value === undefined || value === '' ? null : Number(value));

/** Rows for export: the product's own row, or one per size; a product listed twice is exported once. */
export function exportRows(products: ProductRow[], sizesByProduct: Map<number, SizeRow[]>): SheetRow[] {
  const rows: SheetRow[] = [];
  const seen = new Set<number>();
  for (const product of products) {
    if (seen.has(product.id)) continue;
    seen.add(product.id);
    const shared: SheetRow = {
      product_id: product.id,
      name: product.name,
      category: product.category_name ?? '',
      brand: product.brand_name ?? '',
      description: normalizeLineBreaks(product.description ?? ''),
      status: product.status,
      featured: yesNo(product.featured),
      rate_changes: yesNo(product.rate_changes_frequently === true),
      track_stock: yesNo(product.track_stock_quantity),
      colors: (product.colors ?? []).map((color) => `${color.name} ${color.hex}`).join('; '),
      image: storedImage(product) ?? '',
      image_changed: 'No',
      cost: amount(product.purchasing_price),
    };
    const sizes = sizesByProduct.get(product.id) ?? [];
    if (sizes.length === 0) {
      rows.push({ ...shared, stock: product.stock, ...selling(product) });
      continue;
    }
    for (const size of sizes) {
      rows.push({
        ...shared,
        // A size's own cost; empty when it has none (the product's is used), so it imports back as it was.
        cost: amount(size.purchasing_price),
        size_id: size.id,
        size_name: size.size_name,
        size_code: size.size_code,
        sku: size.sku ?? '',
        size_active: yesNo(size.status === 'active'),
        default_size: yesNo(product.default_size_id === size.id),
        stock: size.stock,
        ...selling(size),
      });
    }
  }
  return rows;
}

/** The product's picture link as the file shows it: the uploaded one, else the legacy Rails path. */
export function storedImage(product: Pick<ProductRow, 'image_file_url' | 'image'>): string | null {
  return product.image_file_url ?? product.image ?? null;
}

/** A discount is exported only when it really lowers the price, so a file re-imports cleanly. */
function selling(row: ProductRow | SizeRow): SheetRow {
  return {
    single: yesNo(row.sell_single !== false),
    single_price: amount(row.selling_price),
    single_discount: row.has_discount ? amount(row.discounted_price) : null,
    single_discount_pct: row.discount_percent != null ? Number(row.discount_percent) : null,
    pack: yesNo(Boolean(row.sell_pack)),
    pack_mode: row.pack_mode === 'bulk' ? 'Bulk' : 'Pack',
    pack_size: row.pack_size ?? null,
    pack_price: amount(row.pack_price),
    pack_discount: row.pack_has_discount ? amount(row.pack_discounted_price) : null,
    pack_discount_pct: row.pack_discount_percent != null ? Number(row.pack_discount_percent) : null,
    weight: row.weight_grams ?? null,
    pack_weight: row.pack_weight_grams ?? null,
  };
}

// --- Import ------------------------------------------------------------------------------------

export interface ImportError {
  row: number | null;
  message: string;
}

/** What is stored, for matching and comparing. */
export interface ImportContext {
  categories: { id: number; name: string }[];
  /** The brands, for the Brand column (added after the port). */
  brands?: { id: number; name: string }[];
  products: Map<number, ProductRow>;
  sizes: Map<number, SizeRow[]>;
  /** Slugs and SKUs in use, lower case, with their product. */
  slugs: Set<string>;
  skus: Map<string, number>;
}

export interface ProductAttrs {
  name: string;
  slug?: string;
  category_id: number;
  /** Only when the rows give a brand: apply_product_import keeps the stored one otherwise. */
  brand_id?: number;
  description: string | null;
  status: string;
  featured: boolean;
  rate_changes_frequently: boolean;
  track_stock_quantity: boolean;
  colors: { name: string; hex: string }[];
  purchasing_price: number;
  selling_price: number | null;
  discounted_price: number | null;
  stock: number;
  sell_single: boolean;
  sell_pack: boolean;
  pack_size: number | null;
  pack_price: number | null;
  pack_discounted_price: number | null;
  /** Only when the file has the percentage columns (added after the port); null clears them. */
  discount_percent?: number | null;
  pack_discount_percent?: number | null;
  /** Only when the file gives it (the Pack Or Bulk column). */
  pack_mode?: 'pack' | 'bulk';
  /** Only when the file gives them (the weight columns, a cell with a value): grams. */
  weight_grams?: number;
  pack_weight_grams?: number;
}

export interface SizeAttrs {
  size_name: string;
  size_code: string;
  sku: string | null;
  status: string;
  stock: number;
  selling_price: number | null;
  discounted_price: number | null;
  purchasing_price: number | null;
  sell_single: boolean;
  sell_pack: boolean;
  pack_size: number | null;
  pack_price: number | null;
  pack_discounted_price: number | null;
  /** Only when the file has the percentage columns (added after the port); null clears them. */
  discount_percent?: number | null;
  pack_discount_percent?: number | null;
  /** Only when the file gives it (the Pack Or Bulk column). */
  pack_mode?: 'pack' | 'bulk';
  /** Only when the file gives them (the weight columns, a cell with a value): grams. */
  weight_grams?: number;
  pack_weight_grams?: number;
}

export interface ProductChange {
  id: number | null;
  attrs: ProductAttrs;
  sizes: { id: number | null; attrs: SizeAttrs; is_default: boolean }[];
  /** A new picture (Image Changed = Yes): the link in the file, and the first row giving it. */
  image?: { source: string; row: number };
}

export interface ImportPlan {
  changes: ProductChange[];
  created: number;
  updated: number;
  unchanged: number;
  errors: ImportError[];
}

/** The rows of a sheet as the header row names them; missing required columns are errors. */
export function readTable(table: unknown[][]): { rows: { number: number; values: SheetRow }[]; errors: ImportError[] } {
  const errors: ImportError[] = [];
  const header = (table[0] ?? []).map((cell) => text(cell).toLowerCase());
  const index = new Map<ColumnKey, number>();
  for (const column of COLUMNS) {
    const at = header.indexOf(column.header.toLowerCase());
    if (at >= 0) index.set(column.key, at);
  }
  const missing = REQUIRED.filter((key) => !index.has(key)).map((key) => COLUMNS.find((column) => column.key === key)!.header);
  if (missing.length > 0) {
    errors.push({
      row: 1,
      message: `The file is missing the column${missing.length > 1 ? 's' : ''} ${missing.map((name) => `“${name}”`).join(', ')}. Export the products again to get a file with every column.`,
    });
    return { rows: [], errors };
  }
  const rows: { number: number; values: SheetRow }[] = [];
  table.slice(1).forEach((cells, offset) => {
    const values: SheetRow = {};
    for (const [key, at] of index) values[key] = text(cells[at]) || null;
    if (Object.values(values).some((value) => value !== null)) rows.push({ number: offset + 2, values });
  });
  if (rows.length === 0) errors.push({ row: null, message: 'The file has no product rows.' });
  return { rows, errors };
}

/** A cell as text: numbers as typed, Excel's rich text and links as their text. */
export function text(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'string') return cell.trim();
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : '';
  if (typeof cell === 'boolean') return cell ? 'Yes' : 'No';
  if (cell instanceof Date) return cell.toISOString();
  if (typeof cell === 'object') {
    const value = cell as { richText?: { text: string }[]; text?: unknown; result?: unknown };
    if (Array.isArray(value.richText))
      return value.richText
        .map((part) => part.text)
        .join('')
        .trim();
    if (value.result !== undefined) return text(value.result);
    if (value.text !== undefined) return text(value.text);
  }
  return String(cell).trim();
}

const YES = new Set(['yes', 'y', 'true', '1']);
const NO = new Set(['no', 'n', 'false', '0']);

/** A product name as rows are matched by it: case, surrounding and repeated spaces don't count. */
export function normalizedName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

interface ParsedRow {
  number: number;
  /** The product the row updates (by its Product ID, or the one product with its name); null adds one. */
  productId: number | null;
  /** Whether the Product ID column named the product (else its name did, or it is new). */
  byId: boolean;
  /** The product's own columns; null where the cell is empty (the stored value, or a new product's default). */
  product: {
    name: string;
    category_id: number;
    /** The Brand cell's brand; null when the cell is empty (the stored brand stays). */
    brand_id: number | null;
    description: string | null;
    status: string | null;
    featured: boolean | null;
    rate_changes_frequently: boolean | null;
    track_stock_quantity: boolean | null;
    colors: { name: string; hex: string }[] | null;
    purchasing_price: number | null;
    /** The new picture's link where Image Changed is Yes; null leaves the picture as it is. */
    image: string | null;
  };
  /** The size, its empty cells filled from the stored size it matches. */
  size: {
    id: number | null;
    name: string;
    code: string;
    sku: string | null;
    active: boolean;
    isDefault: boolean;
    match: SizeRow | undefined;
    cost: number | null;
  } | null;
  /** Stock and selling, empty cells filled from the stored variant (except the discounts). */
  selling: Pick<
    SizeAttrs,
    | 'stock'
    | 'sell_single'
    | 'selling_price'
    | 'discounted_price'
    | 'sell_pack'
    | 'pack_size'
    | 'pack_price'
    | 'pack_discounted_price'
    | 'discount_percent'
    | 'pack_discount_percent'
    | 'pack_mode'
    | 'weight_grams'
    | 'pack_weight_grams'
  >;
}

/** A row's size among the product's stored sizes: by Size ID, else by SKU, else by name. */
function matchSize(size: { id: number | null; name: string; sku: string | null }, storedSizes: SizeRow[]): SizeRow | undefined {
  if (size.id !== null) return storedSizes.find((candidate) => candidate.id === size.id);
  return storedSizes.find(
    (candidate) => (size.sku && candidate.sku?.toLowerCase() === size.sku.toLowerCase()) || candidate.size_name.toLowerCase() === size.name.toLowerCase(),
  );
}

/** The one value the rows of a product give a column (empty cells aside), or null when none does. */
function given<T>(values: (T | null)[]): T | null {
  return values.find((value) => value !== null) ?? null;
}

/** Reads every row, checks it, groups rows by product and compares them with what is stored. */
export function planImport(rows: { number: number; values: SheetRow }[], context: ImportContext): ImportPlan {
  const errors: ImportError[] = [];
  const parsed: ParsedRow[] = [];
  // Live products by name, for rows without a Product ID.
  const byName = new Map<string, number[]>();
  for (const product of [...context.products.values()].sort((a, b) => a.id - b.id)) {
    const key = normalizedName(product.name);
    byName.set(key, [...(byName.get(key) ?? []), product.id]);
  }
  for (const row of rows) {
    const problems: string[] = [];
    const result = parseRow(row, context, byName, problems);
    for (const message of problems) errors.push({ row: row.number, message });
    if (result && problems.length === 0) parsed.push(result);
  }

  // Group rows by product: existing ones by ID (given, or found by name), new ones by name.
  const groups = new Map<string, ParsedRow[]>();
  for (const row of parsed) {
    const key = row.productId !== null ? `id:${row.productId}` : `new:${normalizedName(row.product.name)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const changes: ProductChange[] = [];
  let unchanged = 0;
  const fileSkus = new Map<string, number>();
  const fileSlugs = new Set<string>();
  for (const group of groups.values()) {
    const first = group[0];
    const label = first.productId !== null ? `Product ${first.productId}` : `“${first.product.name}”`;
    const rowsText = (list: ParsedRow[]) => list.map((row) => row.number).join(', ');
    const before = errors.length;

    // Rows of one product must agree on the product's own columns (a size has its own cost); empty
    // cells don't count.
    const sized = group.filter((row) => row.size !== null);
    const shared = [
      'name',
      'category_id',
      'brand_id',
      'description',
      'status',
      'featured',
      'rate_changes_frequently',
      'track_stock_quantity',
      'image',
    ] as const;
    for (const field of sized.length > 0 ? shared : [...shared, 'purchasing_price' as const]) {
      const cells = group.map((row) => (field === 'name' ? normalizedName(row.product.name) : row.product[field])).filter((value) => value !== null);
      const values = new Set(cells.map((value) => JSON.stringify(value)));
      if (values.size > 1)
        errors.push({
          row: first.number,
          message: `${label}: rows ${rowsText(group)} have different ${FIELD_LABELS[field]}. Use the same value on every row of the product.`,
        });
    }
    if (new Set(group.filter((row) => row.product.colors !== null).map((row) => JSON.stringify(row.product.colors))).size > 1) {
      errors.push({ row: first.number, message: `${label}: rows ${rowsText(group)} have different Colors. Use the same colors on every row of the product.` });
    }
    if (sized.length > 0 && sized.length < group.length) {
      errors.push({
        row: first.number,
        message: `${label}: rows ${rowsText(group)} mix a row without a size and rows with sizes. A product with sizes needs one row per size.`,
      });
    }
    if (sized.length === 0 && group.length > 1) {
      errors.push({
        row: group[1].number,
        message: `${label} is listed more than once (rows ${rowsText(group)}). Give each size a Size Name, or keep one row.`,
      });
    }

    const stored = first.productId !== null ? context.products.get(first.productId) : undefined;
    const storedSizes = first.productId !== null ? (context.sizes.get(first.productId) ?? []) : [];
    if (stored && storedSizes.length > 0 && sized.length === 0) {
      errors.push({ row: first.number, message: `${label} has sizes: list one row per size, with its Size Name.` });
    }

    // Sizes: matched by Size ID, else by SKU, else by name, within the product (matchSize).
    const sizeChanges: ProductChange['sizes'] = [];
    const seenSizes = new Set<string>();
    let defaults = 0;
    for (const row of sized) {
      const size = row.size!;
      const match = size.match;
      if (size.id !== null && !match)
        errors.push({ row: row.number, message: `Size ID ${size.id} isn't a size of ${label}. Leave Size ID empty to add a new size.` });
      const key = match ? `id:${match.id}` : `name:${size.name.toLowerCase()}`;
      if (seenSizes.has(key)) errors.push({ row: row.number, message: `${label}: the size “${match?.size_name ?? size.name}” is listed more than once.` });
      seenSizes.add(key);
      if (size.sku) {
        const lower = size.sku.toLowerCase();
        const owner = context.skus.get(lower);
        if (owner !== undefined && owner !== first.productId)
          errors.push({ row: row.number, message: `The SKU “${size.sku}” is already used by product ${owner}.` });
        if (fileSkus.has(lower) && fileSkus.get(lower) !== row.number)
          errors.push({ row: row.number, message: `The SKU “${size.sku}” is used on more than one row.` });
        fileSkus.set(lower, row.number);
      }
      if (size.isDefault) defaults += 1;
      sizeChanges.push({
        id: match?.id ?? null,
        is_default: size.isDefault,
        attrs: {
          size_name: size.name,
          size_code: size.code,
          sku: size.sku,
          status: size.active ? 'active' : 'inactive',
          purchasing_price: size.cost,
          ...row.selling,
        },
      });
    }
    if (defaults > 1) errors.push({ row: sized[0].number, message: `${label}: only one size can be the Default Size.` });
    if (errors.length > before) continue;

    // The product's own columns: what its rows give, else what is stored, else a new product's
    // defaults. A product found by name keeps its stored name. A product with sizes is priced by its
    // default size.
    const main = sizeChanges.find((size) => size.is_default) ?? sizeChanges.find((size) => size.attrs.status === 'active') ?? sizeChanges[0];
    const own = sized.length === 0 ? first.selling : null;
    const column = <K extends keyof ParsedRow['product']>(field: K) => given(group.map((row) => row.product[field]));
    const attrs: ProductAttrs = {
      name: group.find((row) => row.byId)?.product.name ?? stored?.name ?? first.product.name,
      category_id: first.product.category_id,
      description: column('description') ?? stored?.description ?? null,
      status: column('status') ?? stored?.status ?? 'published',
      featured: column('featured') ?? stored?.featured ?? false,
      rate_changes_frequently: column('rate_changes_frequently') ?? stored?.rate_changes_frequently ?? false,
      track_stock_quantity: column('track_stock_quantity') ?? stored?.track_stock_quantity ?? true,
      colors: column('colors') ?? stored?.colors ?? [],
      // Sizes have their own cost; a stored product with sizes keeps its own as the fallback.
      purchasing_price:
        (sized.length === 0 ? column('purchasing_price') : stored ? null : main.attrs.purchasing_price) ?? amount(stored?.purchasing_price) ?? 0,
      // A stored product with sizes keeps its own price columns: its sizes price it.
      selling_price: own ? own.selling_price : stored ? amount(stored.selling_price) : (main.attrs.selling_price ?? main.attrs.pack_price),
      discounted_price: own
        ? own.discounted_price
        : stored
          ? realDiscount(stored.discounted_price, stored.selling_price)
          : main.attrs.sell_single
            ? main.attrs.discounted_price
            : null,
      stock: own ? own.stock : (stored?.stock ?? 0),
      sell_single: own ? own.sell_single : true,
      sell_pack: own ? own.sell_pack : false,
      pack_size: own ? own.pack_size : (amount(stored?.pack_size) ?? null),
      pack_price: own ? own.pack_price : (amount(stored?.pack_price) ?? null),
      pack_discounted_price: own ? own.pack_discounted_price : (amount(stored?.pack_discounted_price) ?? null),
      // The percentages, when the file has their columns.
      ...(own && 'discount_percent' in own && { discount_percent: own.discount_percent }),
      ...(own && 'pack_discount_percent' in own && { pack_discount_percent: own.pack_discount_percent }),
      ...(own?.pack_mode && { pack_mode: own.pack_mode }),
      ...(own?.weight_grams !== undefined && { weight_grams: own.weight_grams }),
      ...(own?.pack_weight_grams !== undefined && { pack_weight_grams: own.pack_weight_grams }),
    };
    if (!attrs.selling_price) attrs.selling_price = amount(stored?.selling_price) ?? attrs.pack_price;
    const brandId = column('brand_id');
    if (brandId !== null) attrs.brand_id = brandId;
    if (!stored) {
      let slug = parameterize(attrs.name) || 'product';
      for (let n = 2; context.slugs.has(slug) || fileSlugs.has(slug); n += 1) slug = `${parameterize(attrs.name) || 'product'}-${n}`;
      fileSlugs.add(slug);
      attrs.slug = slug;
    }

    const change: ProductChange = { id: stored?.id ?? null, attrs, sizes: sizeChanges };
    // A new picture, unless it is the link already stored.
    const image = column('image');
    if (image !== null && image !== (stored ? storedImage(stored) : null)) {
      change.image = { source: image, row: group.find((row) => row.product.image === image)!.number };
    }
    if (stored && !change.image && sameProduct(stored, storedSizes, change)) unchanged += 1;
    else changes.push(change);
  }

  return {
    changes: errors.length > 0 ? [] : changes,
    created: changes.filter((change) => change.id === null).length,
    updated: changes.filter((change) => change.id !== null).length,
    unchanged,
    errors: errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0)),
  };
}

const FIELD_LABELS = {
  name: 'Product Name',
  category_id: 'Category',
  brand_id: 'Brand',
  description: 'Description',
  status: 'Status',
  featured: 'Featured',
  rate_changes_frequently: 'Rate Changes Frequently',
  track_stock_quantity: 'Track Stock',
  purchasing_price: 'Cost Per Piece',
  image: 'Image URL (with Image Changed Yes)',
} as const;

function parseRow(row: { number: number; values: SheetRow }, context: ImportContext, byName: Map<string, number[]>, problems: string[]): ParsedRow | null {
  const value = (key: ColumnKey) => (row.values[key] === null || row.values[key] === undefined ? '' : String(row.values[key]).trim());
  /** Yes / No; null when the cell is empty. */
  const flag = (key: ColumnKey, label: string) => {
    const cell = value(key).toLowerCase();
    if (cell === '') return null;
    if (YES.has(cell)) return true;
    if (NO.has(cell)) return false;
    problems.push(`${label} must be Yes or No (it is “${value(key)}”).`);
    return null;
  };
  const number = (key: ColumnKey, label: string, options: { whole?: boolean; min?: number; decimals?: number } = {}) => {
    const cell = value(key).replace(/,/g, '');
    if (cell === '') return null;
    const parsed = Number(cell);
    if (!Number.isFinite(parsed)) {
      problems.push(`${label} must be a number (it is “${value(key)}”).`);
      return null;
    }
    if (options.whole && !Number.isInteger(parsed)) problems.push(`${label} must be a whole number.`);
    if (options.min !== undefined && parsed < options.min) problems.push(`${label} can't be less than ${options.min}.`);
    if (options.decimals !== undefined) {
      // Excel may store 4.66 as 4.659999999999999: that is still 4.66, but 4.666 is refused.
      const scale = 10 ** options.decimals;
      const rounded = Math.round(parsed * scale) / scale;
      if (Math.abs(parsed - rounded) > 1e-9 * Math.max(1, Math.abs(parsed))) {
        problems.push(`${label} can have at most ${options.decimals} decimal places (it is “${value(key)}”).`);
        return null;
      }
      return rounded;
    }
    return parsed;
  };

  // The product: by Product ID, else the one live product with this name, else a new one.
  const idCell = number('product_id', 'Product ID', { whole: true, min: 1 });
  if (idCell !== null && !context.products.has(idCell)) {
    problems.push(`Product ID ${idCell} doesn't exist. Leave Product ID empty to add a new product.`);
  }
  const name = value('name');
  if (!name) problems.push('Product Name is empty.');
  let productId = idCell;
  if (idCell === null && name) {
    const matches = byName.get(normalizedName(name)) ?? [];
    if (matches.length === 1) productId = matches[0];
    else if (matches.length > 1) {
      problems.push(`“${name}” matches ${matches.length} products (IDs ${matches.join(', ')}). Put the Product ID of the one to update in this row.`);
    }
  }
  const stored = productId !== null ? context.products.get(productId) : undefined;
  const storedSizes = stored ? (context.sizes.get(stored.id) ?? []) : [];

  const categoryName = value('category');
  const category = context.categories.find((candidate) => candidate.name.toLowerCase() === categoryName.toLowerCase());
  if (!categoryName) problems.push('Category is empty.');
  else if (!category)
    problems.push(
      `The category “${categoryName}” doesn't exist. Create it first, or use one of: ${context.categories.map((candidate) => candidate.name).join(', ')}.`,
    );
  const brandName = value('brand');
  const brand = brandName ? (context.brands ?? []).find((candidate) => candidate.name.toLowerCase() === brandName.toLowerCase()) : undefined;
  if (brandName && !brand) {
    const known = (context.brands ?? []).map((candidate) => candidate.name);
    problems.push(`The brand “${brandName}” doesn't exist. Add it in Catalog → Brands first${known.length > 0 ? `, or use one of: ${known.join(', ')}` : ''}.`);
  }
  const status = value('status') ? value('status').toLowerCase() : null;
  if (status !== null && status !== 'published' && status !== 'draft') problems.push('Status must be “published” or “draft”.');
  const featured = flag('featured', 'Featured');
  const rateChanges = flag('rate_changes', 'Rate Changes Frequently');
  const trackStock = flag('track_stock', 'Track Stock');
  const colors = value('colors') ? parseColors(value('colors'), problems) : null;
  const image = flag('image_changed', 'Image Changed') === true ? parseImageLink(value('image'), problems) : null;

  // The size, matched among the stored ones; its empty cells keep what that size has.
  const sizeName = value('size_name');
  const sizeId = number('size_id', 'Size ID', { whole: true, min: 1 });
  if (sizeId !== null && !sizeName) problems.push('Size Name is empty (the row has a Size ID).');
  const sizeMatch = sizeName ? matchSize({ id: sizeId, name: sizeName, sku: value('sku') || null }, storedSizes) : undefined;
  const sizeActive = flag('size_active', 'Size Active');
  const isDefault = flag('default_size', 'Default Size');
  const cost = number('cost', 'Cost Per Piece', { min: 0, decimals: COST_DECIMALS });

  // What is stored for this row's variant: its size, or the product itself when it has no sizes.
  const variant: ProductRow | SizeRow | undefined = sizeName ? sizeMatch : stored && storedSizes.length === 0 ? stored : undefined;
  const kept = <T>(cell: T | null, storedValue: T | null | undefined, fallback: T | null): T | null =>
    cell !== null ? cell : storedValue !== null && storedValue !== undefined ? storedValue : fallback;

  // Stock: an empty cell keeps the stored count; a new product or size needs one if it tracks stock.
  const tracked = trackStock ?? stored?.track_stock_quantity ?? true;
  let stock = kept(number('stock', 'Stock', { whole: true, min: 0 }), variant?.stock, null);
  if (stock === null && value('stock') === '') {
    if (tracked) problems.push('Stock is empty.');
    else stock = 0;
  }

  // Pack Or Bulk: an empty cell keeps how the variant sells now.
  const modeCell = value('pack_mode').toLowerCase();
  if (modeCell && modeCell !== 'pack' && modeCell !== 'bulk') problems.push(`Pack Or Bulk must be Pack or Bulk (it is “${value('pack_mode')}”).`);
  const packMode: 'pack' | 'bulk' | null = modeCell === 'bulk' ? 'bulk' : modeCell === 'pack' ? 'pack' : null;

  // Weights in grams (added with courier delivery): an empty cell keeps the stored weight.
  const grams = (key: 'weight' | 'pack_weight', label: string) => {
    const found = number(key, label, { whole: true, min: 1 });
    if (found !== null && found > WEIGHT_LIMITS.maxGrams) {
      problems.push(`${label} must be from 1 to ${WEIGHT_LIMITS.maxGrams} grams (100 kg).`);
      return null;
    }
    return found;
  };
  const weight = grams('weight', 'Weight (g)');
  const packWeight = grams('pack_weight', 'Pack Weight (g)');

  const selling = {
    sell_single: kept(flag('single', 'Single Piece'), variant ? variant.sell_single !== false : undefined, true)!,
    selling_price: kept(number('single_price', 'Single Price', { min: 0 }), amount(variant?.selling_price), null),
    // An empty discount is no discount (as the instructions say), on a stored product too.
    discounted_price: number('single_discount', 'Single Discounted Price', { min: 0 }),
    sell_pack: kept(flag('pack', 'Pack'), variant ? Boolean(variant.sell_pack) : undefined, false)!,
    pack_size: kept(number('pack_size', 'Pieces Per Pack', { whole: true }), amount(variant?.pack_size), null),
    pack_price: kept(number('pack_price', 'Pack Price', { min: 0 }), amount(variant?.pack_price), null),
    pack_discounted_price: number('pack_discount', 'Pack Discounted Price', { min: 0 }),
    // Percentages off, only from a file that has their columns (an empty cell: none).
    ...('single_discount_pct' in row.values && { discount_percent: parsePercent(value('single_discount_pct')) }),
    ...('pack_discount_pct' in row.values && { pack_discount_percent: parsePercent(value('pack_discount_pct')) }),
    ...(packMode && { pack_mode: packMode }),
    ...(weight !== null && { weight_grams: weight }),
    ...(packWeight !== null && { pack_weight_grams: packWeight }),
  };
  for (const problem of sellingErrors(selling)) problems.push(problem.charAt(0).toUpperCase() + problem.slice(1) + '.');

  if (problems.length > 0 || stock === null) return null;
  return {
    number: row.number,
    productId,
    byId: idCell !== null,
    product: {
      name,
      category_id: category!.id,
      brand_id: brand?.id ?? null,
      description: normalizeLineBreaks(value('description')) || null,
      status,
      featured,
      rate_changes_frequently: rateChanges,
      track_stock_quantity: trackStock,
      colors,
      purchasing_price: cost,
      image,
    },
    size: sizeName
      ? {
          id: sizeId,
          name: sizeName,
          code: value('size_code') || sizeMatch?.size_code || sizeName,
          sku: value('sku') || sizeMatch?.sku || null,
          active: sizeActive ?? (sizeMatch ? sizeMatch.status === 'active' : true),
          isDefault: isDefault ?? false,
          match: sizeMatch,
          cost: kept(cost, amount(sizeMatch?.purchasing_price), null),
        }
      : null,
    selling: {
      ...selling,
      stock,
      // A discount of 0 (or none) is no discount; a percentage gives its own discounted price.
      discounted_price: discountedNumber(selling.selling_price, selling.discounted_price, selling.discount_percent),
      pack_discounted_price: discountedNumber(selling.pack_price, selling.pack_discounted_price, selling.pack_discount_percent),
    },
  };
}

/** The longest picture link the import takes. */
export const MAX_IMAGE_LINK = 2000;

/** The Image URL of a row whose Image Changed is Yes: one web link, or a problem (never a removal). */
function parseImageLink(cell: string, problems: string[]): string | null {
  if (!cell) {
    problems.push('Image Changed is Yes but Image URL is empty. Put the link to the new picture in Image URL (to remove a picture, use the product form).');
    return null;
  }
  if ((cell.match(/https?:\/\//gi) ?? []).length > 1) {
    problems.push('Image URL has more than one link. A product has one picture: keep the link to the one to show.');
    return null;
  }
  let url: URL | null = null;
  try {
    url = new URL(cell);
  } catch {
    url = null;
  }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || /\s/.test(cell) || !url.hostname.includes('.')) {
    problems.push(`Image URL must be a web link to a picture, starting with https:// (it is “${cell.length > 80 ? `${cell.slice(0, 80)}…` : cell}”).`);
    return null;
  }
  if (cell.length > MAX_IMAGE_LINK) {
    problems.push(`Image URL is too long (at most ${MAX_IMAGE_LINK} characters).`);
    return null;
  }
  return cell;
}

/** "Red #D32F2F; Blue #1565C0" */
function parseColors(cell: string, problems: string[]): { name: string; hex: string }[] {
  if (!cell) return [];
  const colors: { name: string; hex: string }[] = [];
  for (const part of cell
    .split(';')
    .map((piece) => piece.trim())
    .filter(Boolean)) {
    const match = /^(.*\S)\s+(#[0-9a-fA-F]{6})$/.exec(part);
    if (!match) {
      problems.push(`Colors: “${part}” needs a name and a hex code, like “Red #D32F2F”.`);
      continue;
    }
    colors.push({ name: match[1].trim(), hex: match[2].toUpperCase() });
  }
  const names = colors.map((color) => color.name.toLowerCase());
  if (new Set(names).size !== names.length) problems.push('Colors: two colors have the same name.');
  return colors;
}

const same = (a: unknown, b: unknown) => {
  if ((a === null || a === undefined || a === '') && (b === null || b === undefined || b === '')) return true;
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  return JSON.stringify(a) === JSON.stringify(b);
};

/** Colors compared by name and shade (jsonb stores an object's keys in its own order). */
const sameColors = (a: unknown, b: unknown) => {
  const list = (value: unknown) => (Array.isArray(value) ? (value as { name?: unknown; hex?: unknown }[]) : []);
  const [left, right] = [list(a), list(b)];
  return (
    left.length === right.length &&
    left.every((color, i) => color.name === right[i].name && String(color.hex).toUpperCase() === String(right[i].hex).toUpperCase())
  );
};

/** Whether applying the change would leave the product (and its sizes) as they are. */
function sameProduct(stored: ProductRow, storedSizes: SizeRow[], change: ProductChange): boolean {
  const attrs = change.attrs;
  const productSame =
    same(stored.name, attrs.name) &&
    same(stored.category_id, attrs.category_id) &&
    (attrs.discount_percent === undefined || same(stored.discount_percent, attrs.discount_percent)) &&
    (attrs.pack_mode === undefined || same(stored.pack_mode ?? 'pack', attrs.pack_mode)) &&
    (attrs.pack_discount_percent === undefined || same(stored.pack_discount_percent, attrs.pack_discount_percent)) &&
    (attrs.brand_id === undefined || same(stored.brand_id, attrs.brand_id)) &&
    (attrs.weight_grams === undefined || same(stored.weight_grams ?? null, attrs.weight_grams)) &&
    (attrs.pack_weight_grams === undefined || same(stored.pack_weight_grams ?? null, attrs.pack_weight_grams)) &&
    same(normalizeLineBreaks(stored.description ?? ''), attrs.description === null ? '' : normalizeLineBreaks(attrs.description)) &&
    same(stored.status, attrs.status) &&
    same(stored.featured, attrs.featured) &&
    same(stored.rate_changes_frequently === true, attrs.rate_changes_frequently) &&
    same(stored.track_stock_quantity, attrs.track_stock_quantity) &&
    sameColors(stored.colors, attrs.colors) &&
    same(stored.purchasing_price, attrs.purchasing_price) &&
    same(stored.stock, attrs.stock) &&
    same(stored.selling_price, attrs.selling_price) &&
    same(realDiscount(stored.discounted_price, stored.selling_price), attrs.discounted_price) &&
    same(stored.sell_single, attrs.sell_single) &&
    same(stored.sell_pack, attrs.sell_pack) &&
    same(stored.pack_size, attrs.pack_size) &&
    same(stored.pack_price, attrs.pack_price) &&
    same(realDiscount(stored.pack_discounted_price, stored.pack_price), attrs.pack_discounted_price);
  if (!productSame) return false;
  return change.sizes.every((size) => {
    const current = storedSizes.find((candidate) => candidate.id === size.id);
    if (!current) return false;
    const next = size.attrs;
    return (
      same(current.size_name, next.size_name) &&
      same(current.size_code, next.size_code) &&
      same(current.sku, next.sku) &&
      (next.discount_percent === undefined || same(current.discount_percent ?? null, next.discount_percent)) &&
      (next.pack_mode === undefined || same(current.pack_mode ?? 'pack', next.pack_mode)) &&
      (next.pack_discount_percent === undefined || same(current.pack_discount_percent ?? null, next.pack_discount_percent)) &&
      (next.weight_grams === undefined || same(current.weight_grams ?? null, next.weight_grams)) &&
      (next.pack_weight_grams === undefined || same(current.pack_weight_grams ?? null, next.pack_weight_grams)) &&
      same(current.status, next.status) &&
      same(current.stock, next.stock) &&
      same(current.selling_price, next.selling_price) &&
      same(realDiscount(current.discounted_price, current.selling_price), next.discounted_price) &&
      same(current.purchasing_price, next.purchasing_price) &&
      same(current.sell_single, next.sell_single) &&
      same(current.sell_pack, next.sell_pack) &&
      same(current.pack_size, next.pack_size) &&
      same(current.pack_price, next.pack_price) &&
      same(realDiscount(current.pack_discounted_price, current.pack_price), next.pack_discounted_price) &&
      (!size.is_default || stored.default_size_id === current.id)
    );
  });
}

/** A row's discounted price: from its percentage when it has one (to the paisa), else the cell's (0: none). */
function discountedNumber(price: number | null, discounted: number | null, percent: number | null | undefined): number | null {
  if (percent !== null && percent !== undefined && price !== null && price > 0) return percentOffPrice(price, percent);
  return discounted ? discounted : null;
}

/** A stored discount as the export shows it: only when it really lowers the price (0 or more is none). */
function realDiscount(discount: unknown, price: unknown): number | null {
  if (discount === null || discount === undefined || Number(discount) === 0) return null;
  return price !== null && price !== undefined && Number(discount) >= Number(price) ? null : Number(discount);
}
