import 'server-only';
import { submitCategoryChanges } from '@/lib/server/indexnow';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { authorize, requireAdmin } from '../auth';
import { check, db, findByOriginalIdOrId } from '../data';
import { attachmentChange, purgeLater, purgeUnlessShared, storeImage, validateImage, type AttachmentChange } from '../images';
import { permit, present, renderJson, requireParam, stringParam, type Params } from '../http';
import { castString, Errors, MESSAGES } from '../model';
import type { ActionContext } from '../router';
import { categoryJson, type CategoryRow } from '../serializers';

// Api::CategoriesController and the Category model.

const CATEGORY_COLUMNS = 'id, original_id, name, description, image_url, image_public_id';
const CATEGORY_PARAMS = ['name', 'description', 'image'] as const;

interface StoredCategory extends CategoryRow {
  image_public_id: string | null;
}

/** A live category (archived ones are only for the super admin's Deleted items). */
export async function findCategory(rawId: unknown): Promise<StoredCategory> {
  return findByOriginalIdOrId<StoredCategory>('categories', CATEGORY_COLUMNS, rubyToI(rawId), { live: true });
}

async function reloadCategory(id: number): Promise<StoredCategory> {
  return check(await db().from('categories').select(CATEGORY_COLUMNS).eq('id', id).single()) as StoredCategory;
}

// GET /categories
export async function index(ctx: ActionContext): Promise<Response> {
  let query = db().from('categories').select(CATEGORY_COLUMNS).is('deleted_at', null);
  if (present(ctx.params.search)) query = query.ilike('name', `%${stringParam(ctx.params.search) ?? ''}%`);
  const rows = check(await query.order('created_at', { ascending: false }).order('id', { ascending: false })) as CategoryRow[];
  return renderJson(rows.map(categoryJson));
}

// GET /categories/:id
export async function show(ctx: ActionContext): Promise<Response> {
  return renderJson(categoryJson(await findCategory(ctx.params.id)));
}

interface CategoryAttributes {
  name: string | null;
  description: string | null;
}

function assignCategory(current: CategoryAttributes, permitted: Params): CategoryAttributes {
  const next = { ...current };
  if ('name' in permitted) next.name = castString(permitted.name);
  if ('description' in permitted) next.description = castString(permitted.description);
  return next;
}

/** Category validations: name presence and uniqueness (among live categories), then the image. */
async function categoryErrors(attributes: CategoryAttributes, id: number | null, image: AttachmentChange): Promise<Errors> {
  const errors = new Errors();
  errors.presence('name', attributes.name);
  if (attributes.name !== null) {
    let query = db().from('categories').select('id').eq('name', attributes.name).is('deleted_at', null);
    if (id !== null) query = query.neq('id', id);
    if ((check(await query.limit(1)) ?? []).length > 0) errors.add('name', MESSAGES.taken);
  }
  validateImage(errors, 'image', image, ['image/jpeg', 'image/jpg', 'image/png', 'image/gif']);
  return errors;
}

function invalid(messages: string[]): Response {
  return renderJson({ message: messages.join(', '), errors: messages }, 422);
}

// POST /categories
export async function create(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const permitted = permit(requireParam(ctx.params, 'category'), CATEGORY_PARAMS);
  authorize(await ctx.auth.currentAdmin(), 'category.create');

  const attributes = assignCategory({ name: null, description: null }, permitted);
  const image = await attachmentChange(permitted, 'image');
  const errors = await categoryErrors(attributes, null, image);
  if (!errors.empty) return invalid(errors.fullMessages());

  const stored = await storeImage(image);
  const inserted = await db()
    .from('categories')
    .insert({ ...attributes, image_url: stored?.url ?? null, image_public_id: stored?.publicId ?? null })
    .select(CATEGORY_COLUMNS)
    .single();
  if (inserted.error) {
    purgeLater(stored?.publicId);
    throw new Error(`${inserted.error.code} ${inserted.error.message}`);
  }
  submitCategoryChanges([{ before: null, after: (inserted.data as StoredCategory).name }]);
  return renderJson(categoryJson(inserted.data as StoredCategory), 201);
}

// PUT/PATCH /categories/:id
export async function update(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const category = await findCategory(ctx.params.id);
  authorize(await ctx.auth.currentAdmin(), 'category.update');
  const permitted = permit(requireParam(ctx.params, 'category'), CATEGORY_PARAMS);

  const current = { name: category.name, description: category.description };
  const attributes = assignCategory(current, permitted);
  const image = await attachmentChange(permitted, 'image');
  const errors = await categoryErrors(attributes, category.id, image);
  if (!errors.empty) return invalid(errors.fullMessages());

  const changes: Record<string, unknown> = {};
  if (attributes.name !== current.name) changes.name = attributes.name;
  if (attributes.description !== current.description) changes.description = attributes.description;
  const replacesImage = image.kind === 'attach' || (image.kind === 'remove' && category.image_url !== null);
  const stored = await storeImage(image);
  if (replacesImage) Object.assign(changes, { image_url: stored?.url ?? null, image_public_id: stored?.publicId ?? null });
  if (Object.keys(changes).length > 0) {
    const result = await db().from('categories').update(changes).eq('id', category.id);
    if (result.error) {
      purgeLater(stored?.publicId);
      throw new Error(`${result.error.code} ${result.error.message}`);
    }
  }
  if (replacesImage) purgeUnlessShared(category.image_public_id, { category: category.id });
  const updated = await reloadCategory(category.id);
  submitCategoryChanges([{ before: category.name, after: updated.name }]);
  return renderJson(categoryJson(updated));
}

const HAS_PRODUCTS = 'First delete products against this category.';

// DELETE /categories/:id. Rails failed with a 500 (NOT NULL violation) while products remained;
// F-4 answers that case with a 422 the dashboard can show. The category is archived, not removed
// (F-16): the super admin can restore it from Deleted items, image included.
export async function destroy(ctx: ActionContext): Promise<Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const category = await findCategory(ctx.params.id);
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'category.destroy');

  const products =
    check(await db().from('products').select('id').eq('category_id', category.id).is('deleted_at', null).limit(1)) ?? [];
  if (products.length > 0) {
    return renderJson({ message: HAS_PRODUCTS, errors: [HAS_PRODUCTS], code: 'category_has_products' }, 422);
  }
  check(await db().from('categories').update({ deleted_at: new Date().toISOString(), deleted_by: admin!.id }).eq('id', category.id));
  submitCategoryChanges([{ before: category.name, after: null }]);
  return renderJson({ message: 'Category deleted' });
}
