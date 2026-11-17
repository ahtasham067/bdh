import 'server-only';
import { BRAND_DESCRIPTION_MAX, BRAND_NAME_MAX, brandSlug, type BrandCategory, type BrandSummary } from '@/lib/brands';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { authorize, requireAdmin } from '../auth';
import { check, db } from '../data';
import { RecordNotFound, renderJson, stringParam, type Params } from '../http';
import { attachmentChange, purgeLater, purgeUnlessShared, storeImage, validateImage, type AttachmentChange } from '../images';
import { Errors } from '../model';
import type { ActionContext } from '../router';

// Brands (added after the port): anyone lists them and opens one (with the categories that hold its
// products); admins create, rename, switch off and delete them. A brand still on a product can't be
// deleted. An inactive brand is the admin's only: customers neither list nor open it.
// A brand may have a logo (brand[image], multipart, added later), stored on Cloudinary like a
// category's picture; `image` is in its JSON only when it has one.

interface BrandRow {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  active: boolean;
  image_url: string | null;
  image_public_id: string | null;
}

const COLUMNS = 'id, name, slug, description, active, image_url, image_public_id';

/** The most brands a search (the header's suggestions) returns. */
const SEARCH_LIMIT = 3;

/** The logo types a brand takes (a category's). */
const LOGO_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif'] as const;

/** Published, live products per brand (products_api leaves archived ones out). */
async function productCounts(brandIds: number[], category?: string): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (brandIds.length === 0) return counts;
  let query = db().from('products_api').select('brand_id').in('brand_id', brandIds).eq('status', 'published');
  if (category !== undefined) query = query.eq('category_name', category);
  const rows = check(await query) as { brand_id: number }[];
  for (const row of rows) counts.set(row.brand_id, (counts.get(row.brand_id) ?? 0) + 1);
  return counts;
}

const summary = (row: BrandRow, count: number): BrandSummary => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  description: row.description,
  productCount: count,
  active: row.active,
  ...(row.image_url && { image: row.image_url }),
});

/** The categories that hold a brand's products on sale, each with its count, most products first. */
async function brandCategories(brandId: number): Promise<{ total: number; categories: BrandCategory[] }> {
  const rows = check(await db().from('products_api').select('category_name').eq('brand_id', brandId).eq('status', 'published')) as {
    category_name: string | null;
  }[];
  const byCategory = new Map<string, number>();
  for (const row of rows) if (row.category_name) byCategory.set(row.category_name, (byCategory.get(row.category_name) ?? 0) + 1);
  const categories: BrandCategory[] = [...byCategory.entries()]
    .map(([name, productCount]) => ({ name, productCount }))
    .sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name));
  return { total: rows.length, categories };
}

/** A LIKE pattern that matches the text anywhere, with its own %, _ and \ taken literally. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;

// GET /brands: every brand, by name, with its count of products on sale. Customers get the active
// ones; admins all of them. `search` (the header's suggestions) narrows to the active brands whose
// name holds it, with products on sale, each with its categories. `category=<name>` (the category
// pages' brand filter) gives only the brands with products on sale in that category, with their
// count there.
export async function index(ctx: ActionContext): Promise<Response> {
  const search = (stringParam(ctx.params.search) ?? '').trim().slice(0, BRAND_NAME_MAX);
  if (ctx.params.search !== undefined) {
    if (search.length < 2) return renderJson([]);
    const rows = check(await db().from('brands').select(COLUMNS).eq('active', true).ilike('name', containing(search)).order('name').limit(20)) as BrandRow[];
    const found = [];
    for (const row of rows) {
      const { total, categories } = await brandCategories(row.id);
      if (total > 0) found.push({ ...summary(row, total), categories });
      if (found.length === SEARCH_LIMIT) break;
    }
    return renderJson(found);
  }
  const category = stringParam(ctx.params.category)?.trim() || undefined;
  const admin = await ctx.auth.currentAdmin();
  let query = db().from('brands').select(COLUMNS);
  if (!admin) query = query.eq('active', true);
  const rows = check(await query.order('name')) as BrandRow[];
  const counts = await productCounts(
    rows.map((row) => row.id),
    category,
  );
  const listed = category === undefined ? rows : rows.filter((row) => (counts.get(row.id) ?? 0) > 0);
  return renderJson(listed.map((row) => summary(row, counts.get(row.id) ?? 0)));
}

/** A brand by its slug (the storefront) or its id (the admin). */
async function findBrand(key: unknown): Promise<BrandRow> {
  const text = stringParam(key as Params[string]) ?? '';
  const byId = /^\d+$/.test(text);
  const rows = check(
    await (byId ? db().from('brands').select(COLUMNS).eq('id', rubyToI(text)) : db().from('brands').select(COLUMNS).eq('slug', text.toLowerCase())).limit(1),
  ) as BrandRow[];
  if (rows.length === 0) throw new RecordNotFound();
  return rows[0];
}

// GET /brands/:slug: the brand and the categories that hold its products on sale, most products first.
// An inactive brand is only the admin's to open.
export async function show(ctx: ActionContext): Promise<Response> {
  const brand = await findBrand(ctx.params.id);
  if (!brand.active && !(await ctx.auth.currentAdmin())) throw new RecordNotFound();
  const { total, categories } = await brandCategories(brand.id);
  return renderJson({ ...summary(brand, total), categories });
}

interface BrandFields {
  name?: string;
  description?: string | null;
  /** On or off; anything but a boolean (or "true" / "false") is refused. */
  active?: boolean | 'invalid';
}

/** `{ brand: { … } }`, or the top level. */
function brandSource(params: Params): Params {
  return (
    params.brand && typeof params.brand === 'object' && !Array.isArray(params.brand) && !(params.brand instanceof File) ? params.brand : params
  ) as Params;
}

/** The logo change in a request (none unless `image` is sent; "" removes it). */
async function logoChange(params: Params): Promise<AttachmentChange> {
  return attachmentChange(brandSource(params), 'image');
}

/** The logo's problems (type, size), in the admin's words. */
function logoErrors(change: AttachmentChange): string[] {
  const errors = new Errors();
  validateImage(errors, 'image', change, LOGO_TYPES);
  return errors.fullMessages().map((message) => message.replace(/^Image /, 'Logo: '));
}

/** The brand fields from `{ brand: { name, description, active } }` (or the top level), trimmed. */
function brandFields(params: Params): BrandFields {
  const source = brandSource(params);
  const fields: BrandFields = {};
  if ('name' in source) fields.name = (stringParam(source.name) ?? '').trim().replace(/\s+/g, ' ');
  if ('description' in source) fields.description = (stringParam(source.description) ?? '').trim() || null;
  if ('active' in source) {
    const value = source.active as unknown;
    fields.active = value === true || value === 'true' ? true : value === false || value === 'false' ? false : 'invalid';
  }
  return fields;
}

/** Every problem with a brand's name and description, in the admin's words. */
async function brandErrors(fields: BrandFields, id: number | null): Promise<string[]> {
  const errors: string[] = [];
  if (fields.active === 'invalid') errors.push('Active must be true or false');
  if (fields.name !== undefined) {
    if (fields.name === '') errors.push("Name can't be blank");
    else if (fields.name.length > BRAND_NAME_MAX) errors.push(`Name is too long (at most ${BRAND_NAME_MAX} characters)`);
    else {
      // Names are unique whatever their case, and so are the slugs made from them ("Dollar Pens", "dollar-pens").
      const exact = fields.name.replace(/[\\%_]/g, (character) => `\\${character}`);
      const sameName = check(await db().from('brands').select('id').ilike('name', exact).limit(5)) as { id: number }[];
      const sameSlug = check(await db().from('brands').select('id').eq('slug', brandSlug(fields.name)).limit(5)) as { id: number }[];
      if ([...sameName, ...sameSlug].some((row) => row.id !== id)) errors.push('Name has already been taken');
    }
  }
  if (fields.description && fields.description.length > BRAND_DESCRIPTION_MAX)
    errors.push(`Description is too long (at most ${BRAND_DESCRIPTION_MAX} characters)`);
  return errors;
}

const invalid = (errors: string[]) => renderJson({ message: errors.join(', '), errors }, 422);

// POST /brands { brand: { name, description } }
export async function create(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'brand.create');
  const fields = brandFields(ctx.params);
  if (fields.name === undefined) fields.name = '';
  const logo = await logoChange(ctx.params);
  const errors = [...(await brandErrors(fields, null)), ...logoErrors(logo)];
  if (errors.length > 0) return invalid(errors);
  // The logo goes up first: a refused upload saves nothing (a 422 with a message).
  const stored = await storeImage(logo);
  const inserted = await db()
    .from('brands')
    .insert({
      name: fields.name,
      slug: brandSlug(fields.name),
      description: fields.description ?? null,
      active: fields.active !== false,
      image_url: stored?.url ?? null,
      image_public_id: stored?.publicId ?? null,
    })
    .select(COLUMNS)
    .single();
  if (inserted.error) {
    purgeLater(stored?.publicId);
    throw new Error(`${inserted.error.code} ${inserted.error.message}`);
  }
  return renderJson(summary(inserted.data as BrandRow, 0), 201);
}

// PUT /brands/:id { brand: { name?, description? } }: a new name gives the brand a new slug (its page's address).
export async function update(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'brand.update');
  const brand = await findBrand(ctx.params.id);
  const fields = brandFields(ctx.params);
  const logo = await logoChange(ctx.params);
  const errors = [...(await brandErrors(fields, brand.id)), ...logoErrors(logo)];
  if (errors.length > 0) return invalid(errors);
  const changes: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (fields.name !== undefined) Object.assign(changes, { name: fields.name, slug: brandSlug(fields.name) });
  if (fields.description !== undefined) changes.description = fields.description;
  if (typeof fields.active === 'boolean') changes.active = fields.active;
  const replacesLogo = logo.kind === 'attach' || (logo.kind === 'remove' && brand.image_url !== null);
  const stored = await storeImage(logo);
  if (replacesLogo) Object.assign(changes, { image_url: stored?.url ?? null, image_public_id: stored?.publicId ?? null });
  const updated = await db().from('brands').update(changes).eq('id', brand.id).select(COLUMNS).single();
  if (updated.error) {
    purgeLater(stored?.publicId);
    throw new Error(`${updated.error.code} ${updated.error.message}`);
  }
  const row = updated.data as BrandRow;
  // The old logo goes after the response, unless a product, a category or another brand shows it.
  if (replacesLogo) purgeUnlessShared(brand.image_public_id, { brand: brand.id });
  const counts = await productCounts([row.id]);
  return renderJson(summary(row, counts.get(row.id) ?? 0));
}

// DELETE /brands/:id: refused while a product (archived ones too) still has the brand.
export async function destroy(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), 'brand.destroy');
  const brand = await findBrand(ctx.params.id);
  // Only products in the shop or its admin list count: deleted (archived) ones can't be given another
  // brand, so they don't hold it; the foreign key takes the brand off them (on delete set null).
  const used = await db().from('products').select('id', { count: 'exact', head: true }).eq('brand_id', brand.id).is('deleted_at', null);
  if (used.error) throw new Error(used.error.message);
  if ((used.count ?? 0) > 0) {
    const count = used.count ?? 0;
    return renderJson(
      { message: `This brand is on ${count} product${count === 1 ? '' : 's'}. Choose another brand for ${count === 1 ? 'it' : 'them'} first.` },
      422,
    );
  }
  check(await db().from('brands').delete().eq('id', brand.id));
  purgeUnlessShared(brand.image_public_id, { brand: brand.id });
  return new Response(null, { status: 204 });
}
