import 'server-only';
import { COST_DECIMALS, tooManyCostDecimals } from '@/lib/decimal-places';
import { rubyRoundedDecimalString } from '@/lib/server/rails-compat/decimal';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { authorize, requireAdmin } from '../auth';
import { check, db } from '../data';
import { permit, RecordInvalid, RecordNotFound, renderJson, requireParam, type Params, type ParamValue } from '../http';
import { castDecimal, castInteger, castString, Errors, MESSAGES } from '../model';
import { assignProduct, productAttributes, productErrors, type ProductAttributes } from '../product';
import type { ActionContext } from '../router';
import { sizeRecordJson, type ProductRow, type SizeRow } from '../serializers';
import { findProduct } from './products';

// Api::ProductSizesController: admin tokens of either role, no Pundit. Responses are the raw records.

interface SizeAttributes {
  size_name: string | null;
  size_code: string | null;
  price: string | number | null;
  selling_price: string | number | null;
  purchasing_price: string | number | null;
  stock: number | null;
  sku: string | null;
  status: string | null;
  position: number | null;
  discounted_price: string | number | null;
}

const SIZE_ATTRIBUTES: ReadonlyArray<keyof SizeAttributes> = [
  'size_name',
  'size_code',
  'price',
  'selling_price',
  'purchasing_price',
  'stock',
  'sku',
  'status',
  'position',
  'discounted_price',
];

/** Column defaults of a new size (schema.rb). */
const NEW_SIZE: SizeAttributes = {
  size_name: null,
  size_code: null,
  price: null,
  selling_price: null,
  purchasing_price: null,
  stock: 0,
  sku: null,
  status: 'active',
  position: 0,
  discounted_price: null,
};

/** ProductSizesController#product_size_params (discounted_price cannot be set, D-6). */
const SIZE_PARAMS = ['size_name', 'size_code', 'price', 'selling_price', 'purchasing_price', 'stock', 'sku', 'status', 'position'] as const;

const CASTS: Record<(typeof SIZE_PARAMS)[number], (value: ParamValue | undefined) => unknown> = {
  size_name: castString,
  size_code: castString,
  price: castDecimal,
  selling_price: castDecimal,
  purchasing_price: castDecimal,
  stock: castInteger,
  sku: castString,
  status: castString,
  position: castInteger,
};

interface SizeDraft {
  attributes: SizeAttributes;
  raw: Partial<Record<keyof SizeAttributes, ParamValue>>;
}

function assignSize(current: SizeAttributes, permitted: Params): SizeDraft {
  const attributes = { ...current };
  const raw: SizeDraft['raw'] = {};
  for (const key of SIZE_PARAMS) {
    if (!(key in permitted)) continue;
    (attributes as Record<string, unknown>)[key] = CASTS[key](permitted[key]);
    raw[key] = permitted[key];
  }
  return { attributes, raw };
}

const sizeAttributes = (row: SizeRow): SizeAttributes => Object.fromEntries(SIZE_ATTRIBUTES.map((key) => [key, row[key] ?? null])) as unknown as SizeAttributes;

/** ProductSize validations, in declaration order. */
async function sizeErrors(draft: SizeDraft, id: number | null): Promise<Errors> {
  const { attributes } = draft;
  const beforeCast = (key: keyof SizeAttributes) => (key in draft.raw ? draft.raw[key] : (attributes[key] as ParamValue));
  const errors = new Errors();
  errors.presence('size_name', attributes.size_name);
  errors.presence('size_code', attributes.size_code);
  errors.presence('price', attributes.price);
  errors.numericality('stock', beforeCast('stock'), { greaterThanOrEqualTo: 0 });
  if (attributes.status !== 'active' && attributes.status !== 'inactive') errors.add('status', MESSAGES.inclusion);
  errors.numericality('position', beforeCast('position'), { greaterThanOrEqualTo: 0 });
  if (attributes.sku !== null && attributes.sku.trim() !== '') {
    let query = db().from('product_sizes').select('id').eq('sku', attributes.sku);
    if (id !== null) query = query.neq('id', id);
    if ((check(await query.limit(1)) ?? []).length > 0) errors.add('sku', MESSAGES.taken);
  }
  if (attributes.discounted_price !== null) {
    errors.numericality('discounted_price', beforeCast('discounted_price'), { greaterThanOrEqualTo: 0, scale: 2 });
  }
  // Added after the port: the cost per piece keeps 2 decimal places, a third is refused (not rounded).
  const cost = draft.raw.purchasing_price;
  if ((typeof cost === 'string' || typeof cost === 'number') && tooManyCostDecimals(cost)) {
    errors.add('purchasing_price', `must have at most ${COST_DECIMALS} decimal places`);
  }
  return errors;
}

const decimalValue = (value: string | number | null) => (value === null ? null : Number(rubyRoundedDecimalString(value, 2)));

function changedSizeAttributes(current: SizeAttributes, next: SizeAttributes): Partial<SizeAttributes> {
  const decimals = new Set<keyof SizeAttributes>(['price', 'selling_price', 'purchasing_price', 'discounted_price']);
  const changes: Partial<SizeAttributes> = {};
  for (const key of SIZE_ATTRIBUTES) {
    const same = decimals.has(key)
      ? decimalValue(current[key] as string | number | null) === decimalValue(next[key] as string | number | null)
      : current[key] === next[key];
    if (!same) (changes as Record<string, unknown>)[key] = next[key];
  }
  return changes;
}

function invalid(messages: string[]): Response {
  return renderJson({ message: messages.join(', '), errors: messages }, 422);
}

/**
 * `@product.update!(...)` runs every Product validation first (e.g. D-13's duplicate slug). Rails had
 * already saved the size change when that raised; here nothing is written (one transaction).
 */
async function ensureProductSavable(product: ProductRow, changes: Partial<ProductAttributes>): Promise<void> {
  const draft = assignProduct({ ...productAttributes(product), ...changes }, {});
  if (!(await productErrors(draft, product.id)).empty) throw new RecordInvalid('Product is invalid');
}

async function activeSizeCount(productId: number): Promise<number> {
  const result = await db().from('product_sizes').select('id', { count: 'exact', head: true }).eq('product_id', productId).eq('status', 'active');
  if (result.error) throw new Error(result.error.message);
  return result.count ?? 0;
}

/** `@product.product_sizes.find(params[:id])`. */
export async function findSize(productId: number, rawId: unknown): Promise<SizeRow> {
  const { data, error } = await db().from('product_sizes').select('*').eq('product_id', productId).eq('id', rubyToI(rawId)).limit(1);
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new RecordNotFound(`size ${String(rawId)}`);
  return data[0] as SizeRow;
}

async function reloadSize(id: number): Promise<SizeRow> {
  return check(await db().from('product_sizes').select('*').eq('id', id).single()) as SizeRow;
}

// GET /products/:product_id/sizes
export async function index(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'product.update');
  const product = await findProduct(ctx.params.product_id);
  const rows = check(
    await db().from('product_sizes').select('*').eq('product_id', product.id).eq('status', 'active').order('position').order('id'),
  ) as SizeRow[];
  return renderJson(rows.map(sizeRecordJson));
}

// GET /products/:product_id/sizes/:id
export async function show(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'product.update');
  const product = await findProduct(ctx.params.product_id);
  return renderJson(sizeRecordJson(await findSize(product.id, ctx.params.id)));
}

// POST /products/:product_id/sizes: flags the product and makes the first active size its default.
export async function create(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'product.update');
  const product = await findProduct(ctx.params.product_id);
  const draft = assignSize(NEW_SIZE, permit(requireParam(ctx.params, 'product_size'), SIZE_PARAMS));
  const errors = await sizeErrors(draft, null);
  if (!errors.empty) return invalid(errors.fullMessages());
  await ensureProductSavable(product, { has_sizes: true });

  const id = check(await db().rpc('create_product_size', { p_product_id: product.id, p_size: draft.attributes })) as number;
  return renderJson(sizeRecordJson(await reloadSize(id)), 201);
}

// PUT/PATCH /products/:product_id/sizes/:id
export async function update(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'product.update');
  const product = await findProduct(ctx.params.product_id);
  const size = await findSize(product.id, ctx.params.id);
  const current = sizeAttributes(size);
  const draft = assignSize(current, permit(requireParam(ctx.params, 'product_size'), SIZE_PARAMS));
  const errors = await sizeErrors(draft, size.id);
  if (!errors.empty) return invalid(errors.fullMessages());

  const changes = changedSizeAttributes(current, draft.attributes);
  if (Object.keys(changes).length > 0) check(await db().from('product_sizes').update(changes).eq('id', size.id));
  return renderJson(sizeRecordJson(await reloadSize(size.id)));
}

const DEFAULT_SIZE_MESSAGE = 'Cannot delete default size. Please set another size as default first.';

// DELETE /products/:product_id/sizes/:id
export async function destroy(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'product.update');
  const product = await findProduct(ctx.params.product_id);
  const size = await findSize(product.id, ctx.params.id);
  const active = await activeSizeCount(product.id);
  if (product.default_size_id === size.id && active > 1) {
    return renderJson({ message: DEFAULT_SIZE_MESSAGE, errors: [DEFAULT_SIZE_MESSAGE] }, 422);
  }
  // The product is saved afterwards only when it loses its sizes or its default.
  const remaining = active - (size.status === 'active' ? 1 : 0);
  if (remaining === 0) await ensureProductSavable(product, { has_sizes: false, default_size_id: null });
  else if (product.default_size_id === size.id) await ensureProductSavable(product, {});

  const outcome = check(await db().rpc('delete_product_size', { p_product_id: product.id, p_size_id: size.id })) as string;
  if (outcome === 'blocked') return renderJson({ message: DEFAULT_SIZE_MESSAGE, errors: [DEFAULT_SIZE_MESSAGE] }, 422);
  return renderJson({ message: 'Product size deleted successfully' });
}

// PUT /products/:product_id/sizes/:id/set_default (F-2: Rails never loaded the size and always failed).
export async function setDefault(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'product.update');
  const product = await findProduct(ctx.params.product_id);
  const size = await findSize(product.id, ctx.params.id);
  await ensureProductSavable(product, { default_size_id: size.id });
  if (product.default_size_id !== size.id) {
    check(await db().from('products').update({ default_size_id: size.id }).eq('id', product.id));
  }
  return renderJson({ message: 'Default size updated successfully' });
}

// PUT /products/:product_id/sizes/reorder: { sizes: { "<size id>": position } }, all or nothing.
export async function reorder(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'product.update');
  const product = await findProduct(ctx.params.product_id);
  const sizes = requireParam(ctx.params, 'sizes');

  const positions: Record<string, number | null> = {};
  for (const [rawId, position] of Object.entries(sizes)) {
    const size = await findSize(product.id, rawId);
    const draft = assignSize(sizeAttributes(size), { position });
    if (!(await sizeErrors(draft, size.id)).empty) throw new RecordInvalid('Size is invalid');
    positions[String(size.id)] = draft.attributes.position;
  }
  check(await db().rpc('reorder_product_sizes', { p_product_id: product.id, p_positions: positions }));
  return renderJson({ message: 'Sizes reordered successfully' });
}
