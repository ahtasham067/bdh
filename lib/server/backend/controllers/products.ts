import 'server-only';
import { productPage, submitProductChanges } from '@/lib/server/indexnow';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { authorize, can, requireAdmin, type CurrentAdmin } from '../auth';
import { discountChanged, discountRefused, sizeDiscountsChanged, type DiscountFields } from '../discount-guard';
import { check, db, fetchRange, findByOriginalIdOrId } from '../data';
import { attachmentChange, purgeLater, purgeUnlessShared, storeImage } from '../images';
import { idListParam, permit, present, RecordNotFound, renderJson, requireParam, stringParam, type Params } from '../http';
import { assignProduct, changedAttributes, NEW_PRODUCT, PRODUCT_PARAMS, productAttributes, productErrors, withSlug, type ProductDraft } from '../product';
import { castSizes, defaultSize, sizeConfigErrors, syncPayload, type SizeInput } from '../size-config';
import type { ActionContext } from '../router';
import { productJson, type ProductRow, type SizeRow } from '../serializers';
import { galleryField } from '../product-gallery';
import { listingSortColumn, parseListingSort, parsePriceRange } from '@/lib/listing-filters';

/** `params[:page].to_i > 0 ? ... : default`. */
export function positiveInt(value: unknown, fallback: number): number {
  const number = rubyToI(value);
  return number > 0 ? number : fallback;
}

async function sizesFor(productIds: number[], inactiveToo: boolean): Promise<Map<number, SizeRow[]>> {
  const byProduct = new Map<number, SizeRow[]>();
  if (productIds.length === 0) return byProduct;
  let query = db().from('product_sizes_api').select('*').in('product_id', productIds);
  if (!inactiveToo) query = query.eq('status', 'active');
  const rows = check(await query.order('position').order('id')) as SizeRow[];
  for (const row of rows) byProduct.set(row.product_id, [...(byProduct.get(row.product_id) ?? []), row]);
  return byProduct;
}

/**
 * product_json for each row; active sizes only when `include_sizes=true`, exactly as Rails compares
 * it. `include_sizes=all` (added after the port, for the admin product form) adds the inactive ones.
 */
async function productsJson(ctx: ActionContext, rows: ProductRow[], sizes: 'active' | 'all' | null) {
  const byProduct = sizes
    ? await sizesFor(
        rows.map((row) => row.id),
        sizes === 'all',
      )
    : undefined;
  // Costs are for admins only (those who may edit products).
  const withCost = await productEditor(ctx);
  // The admin list asks whether each product's weight is missing (added for delivery by weight).
  const flagWeight = withCost && ctx.params.include_weight === 'true';
  return rows.map((row) => {
    const json = productJson(row, byProduct ? (byProduct.get(row.id) ?? []) : undefined, withCost);
    if (flagWeight && row.weight_missing === true) json.weightMissing = true;
    return json;
  });
}

/**
 * An admin who may edit products: sees costs, drafts and every size. Every original role may (the
 * Rails rule was "any admin"); a staff account only with the Products section.
 */
async function productEditor(ctx: ActionContext): Promise<boolean> {
  return can(await ctx.auth.currentAdmin(), 'product.update');
}

async function includeSizes(ctx: ActionContext): Promise<'active' | 'all' | null> {
  if (ctx.params.include_sizes === 'true') return 'active';
  if (ctx.params.include_sizes === 'all' && (await productEditor(ctx))) return 'all';
  return null;
}

/** A value for a PostgREST `or` filter, in double quotes so commas and parentheses in it stay text. */
function postgrestQuoted(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** The most products one `ids` list asks for (the wishlist's limit). */
const MAX_IDS = 100;

const SORTS: Record<string, string> = { name: 'name_lower', price: 'effective_price', stock: 'total_stock', newest: 'created_at' };

// Draft products are hidden from the storefront: only admins list, open and filter them.
const hiddenFrom = async (ctx: ActionContext, row: ProductRow) => row.status === 'draft' && !(await productEditor(ctx));

/** `Product.find_by(original_id: id) || Product.find(id)`. */
export async function findProduct(rawId: unknown): Promise<ProductRow> {
  return findByOriginalIdOrId<ProductRow>('products_api', '*', rubyToI(rawId));
}

async function reloadProduct(id: number): Promise<ProductRow> {
  return check(await db().from('products_api').select('*').eq('id', id).single()) as ProductRow;
}

// ProductsController#index
export async function index(ctx: ActionContext): Promise<Response> {
  const { params } = ctx;
  const filters: Array<(query: any) => any> = [];

  const categoryName = stringParam(params.category);
  if (params.category !== undefined && params.category !== 'all' && categoryName !== undefined) {
    const found = check(await db().from('categories').select('id').eq('name', categoryName).is('deleted_at', null).limit(1));
    if (found && found.length > 0) filters.push((query) => query.eq('category_id', found[0].id));
  }
  if (present(params.categoryId)) {
    const categoryId = rubyToI(stringParam(params.categoryId));
    filters.push((query) => query.eq('category_id', categoryId));
  }
  if (present(params.search)) {
    const search = stringParam(params.search) ?? '';
    // A product also matches by its brand's name (added after the port): "dollar" finds Dollar's pens.
    // Only an active brand's: a switched-off brand is not searched.
    const brandIds = (check(await db().from('brands').select('id').eq('active', true).ilike('name', `%${search}%`).limit(50)) as { id: number }[]).map(
      (row) => row.id,
    );
    if (brandIds.length === 0) filters.push((query) => query.ilike('name', `%${search}%`));
    else filters.push((query) => query.or(`name.ilike.${postgrestQuoted(`%${search}%`)},brand_id.in.(${brandIds.join(',')})`));
  }
  // A brand's products (added after the port): `brand` is its slug; an unknown one lists nothing, and
  // so does an inactive one, except for admins.
  const admin = await ctx.auth.currentAdmin();
  if (present(params.brand)) {
    const slug = (stringParam(params.brand) ?? '').toLowerCase();
    let lookup = db().from('brands').select('id').eq('slug', slug);
    if (!admin) lookup = lookup.eq('active', true);
    const brand = check(await lookup.limit(1)) as { id: number }[];
    const brandId = brand[0]?.id ?? -1;
    filters.push((query) => query.eq('brand_id', brandId));
  }
  if (params.stockFilter === 'low') filters.push((query) => query.lte('stock', 10));
  // The home page's featured rail (added after the port).
  if (params.featured === 'true') filters.push((query) => query.eq('featured', true));
  // The wishlist page's saved products (added after the port): those still on sale come back.
  if (params.ids !== undefined) {
    const ids = idListParam(params.ids, MAX_IDS);
    filters.push((query) => query.in('id', ids));
  }
  // The storefront's price range (added after the port), on the price each card shows.
  const price = parsePriceRange(params.minPrice, params.maxPrice);
  if (price.min !== null) filters.push((query) => query.gte('listing_price', price.min));
  if (price.max !== null) filters.push((query) => query.lte('listing_price', price.max));
  // The admin products list (added after the port): low stock counted per size.
  const editor = await productEditor(ctx);
  if (editor && params.stockFilter === 'low_variants') filters.push((query) => query.eq('low_stock', true));
  // Products a way of selling of which has no weight (added for delivery by weight): the admin list's warning.
  if (editor && params.weightMissing === 'true') filters.push((query) => query.eq('weight_missing', true));
  if (!editor) filters.push((query) => query.neq('status', 'draft'));
  else if (params.status === 'published' || params.status === 'draft') filters.push((query) => query.eq('status', params.status));
  // The admin products page sorts (added after the port); the storefront keeps the newest first unless
  // the customer picks another order (lib/listing-filters.ts).
  // The admin's own sorts (with `direction`) come first, so its `name` keeps its direction.
  const adminSort = editor ? SORTS[stringParam(params.sort) ?? ''] : undefined;
  const listingSort = adminSort ? null : listingSortColumn(parseListingSort(params.sort));
  const sortColumn = adminSort ?? listingSort?.column;
  const ascending = listingSort ? listingSort.ascending : params.direction === 'asc';

  const filtered = (query: any) => filters.reduce((current, apply) => apply(current), query);
  const page = positiveInt(params.page, 1);
  const perPage = positiveInt(params.perPage, 10);

  const counted = await filtered(db().from('products_api').select('id', { count: 'exact', head: true }));
  if (counted.error) throw new Error(counted.error.message);
  const totalCount: number = counted.count ?? 0;

  const rows = await fetchRange<ProductRow>(
    (from, to) =>
      (sortColumn
        ? filtered(db().from('products_api').select('*')).order(sortColumn, { ascending, nullsFirst: false })
        : filtered(db().from('products_api').select('*'))
      )
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    (page - 1) * perPage,
    perPage,
  );

  return renderJson({
    products: await productsJson(ctx, rows, await includeSizes(ctx)),
    pagination: { currentPage: page, totalPages: Math.ceil(totalCount / perPage), totalCount, perPage },
  });
}

// ProductsController#show
export async function show(ctx: ActionContext): Promise<Response> {
  const product = await findProduct(ctx.params.id);
  if (await hiddenFrom(ctx, product)) throw new RecordNotFound();
  const [json] = await productsJson(ctx, [product], await includeSizes(ctx));
  // Its pictures, when it has several (added after the port; the cover stays `image`).
  return renderJson({ ...json, ...(await galleryField(product.id)) });
}

// ProductsController#show_by_slug: slug, then name (as typed or with dashes), then a numeric original_id.
export async function showBySlug(ctx: ActionContext): Promise<Response> {
  const slug = stringParam(ctx.params.slug) ?? '';
  const quoted = `"${slug.toLowerCase().replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const lookups = [
    () => db().from('products_api').select('*').eq('slug', slug).order('id').limit(1),
    () => db().from('products_api').select('*').or(`name_lower.eq.${quoted},name_dashed_lower.eq.${quoted}`).order('id').limit(1),
  ];
  if (/^\d+$/.test(slug)) lookups.push(() => db().from('products_api').select('*').eq('original_id', rubyToI(slug)).limit(1));

  for (const lookup of lookups) {
    const rows = check(await lookup()) as ProductRow[];
    if (rows.length > 0 && (await hiddenFrom(ctx, rows[0]))) break;
    if (rows.length > 0) {
      const [json] = await productsJson(ctx, rows, await includeSizes(ctx));
      return renderJson({ ...json, ...(await galleryField(rows[0].id)) });
    }
  }
  return renderJson({ error: 'Product not found' }, 404);
}

// ProductsController#related: up to 12 products of the same category (Rails applies no order).
export async function related(ctx: ActionContext): Promise<Response> {
  const product = await findProduct(ctx.params.id);
  const rows = check(
    await db().from('products_api').select('*').eq('category_id', product.category_id).neq('id', product.id).neq('status', 'draft').order('id').limit(12),
  ) as ProductRow[];
  return renderJson({ success: true, data: await productsJson(ctx, rows, await includeSizes(ctx)) });
}

function invalid(messages: string[]): Response {
  return renderJson({ message: messages.join(', '), errors: messages }, 422);
}

/**
 * The `sizes` param of the admin product form (added after the port): read and checked in full,
 * including against the sizes and SKUs stored. A product with sizes is priced by them, so the
 * product row takes its default size's price (what lists show) and sells single pieces only itself.
 */
async function prepareSizes(permitted: Params, draft: ProductDraft, productId: number | null): Promise<{ sizes: SizeInput[] | null; errors: string[] }> {
  if (!('sizes' in permitted)) return { sizes: null, errors: [] };
  const sizes = castSizes(permitted.sizes);
  if (sizes === null) return { sizes: null, errors: ['The sizes could not be read. Please reload the page and try again.'] };
  const errors = sizeConfigErrors(sizes, { trackStock: draft.attributes.track_stock_quantity !== false });

  const ids = sizes.map((size) => size.id).filter((id): id is number => id !== null);
  const storedStock = new Map<number, number>();
  if (ids.length > 0) {
    const stored =
      productId === null
        ? []
        : (check(await db().from('product_sizes').select('id, stock').eq('product_id', productId).in('id', ids)) as { id: number; stock: number }[]);
    if (stored.length !== new Set(ids).size) errors.push('One of the sizes was changed or removed meanwhile. Please reload the page and try again.');
    for (const row of stored) storedStock.set(row.id, row.stock);
  }
  // Stock left empty (only allowed when it isn't tracked): a size keeps its count, a new one has 0.
  for (const size of sizes) if (size.stock === null) size.stock = (size.id !== null ? storedStock.get(size.id) : undefined) ?? 0;
  const skus = [...new Set(sizes.map((size) => size.sku).filter((sku): sku is string => Boolean(sku)))];
  if (skus.length > 0) {
    const taken = check(await db().from('product_sizes').select('sku, product_id').in('sku', skus)) as { sku: string; product_id: number }[];
    for (const row of taken) if (row.product_id !== productId) errors.push(`The SKU "${row.sku}" is already used by another product.`);
  }

  if (sizes.length === 0) {
    draft.attributes.has_sizes = false;
  } else if (errors.length === 0) {
    const main = defaultSize(sizes)!;
    Object.assign(draft.attributes, {
      has_sizes: true,
      selling_price: main.selling_price ?? main.pack_price,
      discounted_price: main.sell_single ? main.discounted_price : null,
      sell_single: true,
      sell_pack: false,
    });
  }
  return { sizes, errors };
}

async function syncSizes(productId: number, sizes: SizeInput[] | null): Promise<void> {
  if (sizes !== null) check(await db().rpc('sync_product_sizes', { p_product_id: productId, p_sizes: syncPayload(sizes) }));
}

/**
 * Whether a product save changes a discount for someone without the Discounts section (added with
 * sub-users). A product with sizes is priced by them, so its sizes are compared, each with the one
 * stored; otherwise the product's own discounts.
 */
async function changesDiscountWithoutRight(
  admin: CurrentAdmin | null,
  stored: { id: number; attributes: DiscountFields } | null,
  draft: ProductDraft,
  sizes: SizeInput[] | null,
): Promise<boolean> {
  if (can(admin, 'discount.update')) return false;
  if (sizes !== null && sizes.length > 0) {
    const ids = sizes.map((size) => size.id).filter((id): id is number => id !== null);
    const rows =
      stored === null || ids.length === 0
        ? []
        : (check(
            await db()
              .from('product_sizes')
              .select('id, discounted_price, discount_percent, pack_discounted_price, pack_discount_percent')
              .eq('product_id', stored.id)
              .in('id', ids),
          ) as (DiscountFields & { id: number })[]);
    return sizeDiscountsChanged(new Map(rows.map((row) => [row.id, row])), sizes);
  }
  return discountChanged(stored?.attributes ?? null, draft.attributes);
}

// ProductsController#create
export async function create(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const permitted = permit(requireParam(ctx.params, 'product'), PRODUCT_PARAMS);
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'product.create');

  const draft = assignProduct(NEW_PRODUCT, permitted);
  const image = await attachmentChange(permitted, 'image_file');
  const sizes = await prepareSizes(permitted, draft, null);
  if (await changesDiscountWithoutRight(admin, null, draft, sizes.sizes)) return discountRefused();
  const errors = await productErrors(draft, null, image);
  if (!errors.empty || sizes.errors.length > 0) return invalid([...errors.fullMessages(), ...sizes.errors]);

  const stored = await storeImage(image);
  const inserted = await db()
    .from('products')
    .insert({ ...withSlug(draft.attributes), image_file_url: stored?.url ?? null, image_file_public_id: stored?.publicId ?? null })
    .select('id')
    .single();
  if (inserted.error) {
    purgeLater(stored?.publicId);
    throw new Error(`${inserted.error.code} ${inserted.error.message}`);
  }
  await syncSizes(inserted.data.id, sizes.sizes);
  const created = await reloadProduct(inserted.data.id);
  submitProductChanges([{ before: null, after: productPage(created) }]);
  return renderJson(productJson(created, undefined, true), 201);
}

// ProductsController#update
export async function update(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const product = await findProduct(ctx.params.id);
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'product.update');
  const permitted = permit(requireParam(ctx.params, 'product'), PRODUCT_PARAMS);

  const current = productAttributes(product);
  const draft = assignProduct(current, permitted);
  const image = await attachmentChange(permitted, 'image_file');
  const sizes = await prepareSizes(permitted, draft, product.id);
  if (await changesDiscountWithoutRight(admin, { id: product.id, attributes: current }, draft, sizes.sizes)) return discountRefused();
  const errors = await productErrors(draft, product.id, image);
  if (!errors.empty || sizes.errors.length > 0) return invalid([...errors.fullMessages(), ...sizes.errors]);

  const changes: Record<string, unknown> = changedAttributes(current, withSlug(draft.attributes));
  const replacesImage = image.kind === 'attach' || (image.kind === 'remove' && product.image_file_url !== null);
  const stored = await storeImage(image);
  if (replacesImage) Object.assign(changes, { image_file_url: stored?.url ?? null, image_file_public_id: stored?.publicId ?? null });
  // Removing the picture also clears the legacy Rails image path, so it can't come back as a fallback.
  if (image.kind === 'remove' && product.image) changes.image = null;
  if (Object.keys(changes).length > 0) {
    const result = await db().from('products').update(changes).eq('id', product.id);
    if (result.error) {
      purgeLater(stored?.publicId);
      throw new Error(`${result.error.code} ${result.error.message}`);
    }
  }
  await syncSizes(product.id, sizes.sizes);
  if (replacesImage) purgeUnlessShared(product.image_file_public_id, { product: product.id });
  const updated = await reloadProduct(product.id);
  submitProductChanges([{ before: productPage(product), after: productPage(updated) }]);
  return renderJson(productJson(updated, undefined, true));
}

// ProductsController#destroy: sizes go with the product (their order items are unlinked), then the image.
export async function destroy(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const product = await findProduct(ctx.params.id);
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'product.destroy');
  // Archived, not removed (F-16): orders keep their items, and the super admin can restore it from
  // Deleted items with its sizes and image.
  check(await db().from('products').update({ deleted_at: new Date().toISOString(), deleted_by: admin!.id }).eq('id', product.id));
  submitProductChanges([{ before: productPage(product), after: null }]);
  return renderJson({ message: 'Product deleted' });
}
