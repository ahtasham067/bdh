import 'server-only';
import { destroyImage } from '@/lib/server/cloudinary';
import { productPagesNow, submitCategoryChanges, submitProductChanges } from '@/lib/server/indexnow';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import {
  bulkIds,
  MAX_BULK,
  NOT_IN_DELETED,
  purgeArchivedProduct,
  restoreArchivedProduct,
  runBulk,
  type ArchiveResult,
  type PurgeSteps,
  type RestoreSteps,
} from '../archive-actions';
import { authorize, requireAdmin } from '../auth';
import { check, db } from '../data';
import { renderJson, stringParam } from '../http';
import { imageShared } from '../images';
import type { ActionContext } from '../router';
import { positiveInt } from './products';

// Added after the port: products and categories are archived (soft-deleted) rather than removed.
// Only the super admin lists and restores them, and permanently deletes archived products (one or a
// selection, with their images: archive-actions.ts); every other role gets 403 (NotAuthorized).

interface ArchivedRow {
  id: number;
  name: string;
  deleted_at: string;
  deleted_by: number | null;
}

const PER_PAGE = 20;

/** The admins who archived the rows, by id, for "deleted by". */
async function adminNames(rows: ArchivedRow[]): Promise<Map<number, string>> {
  const ids = [...new Set(rows.map((row) => row.deleted_by).filter((id): id is number => id !== null))];
  if (ids.length === 0) return new Map();
  const admins = check(await db().from('admin_users').select('id, username').in('id', ids)) as { id: number; username: string }[];
  return new Map(admins.map((admin) => [admin.id, admin.username]));
}

function pagination(page: number, perPage: number, total: number) {
  return { currentPage: page, perPage, totalCount: total, totalPages: Math.max(1, Math.ceil(total / perPage)) };
}

/** A stored UTC time (`2026-10-01T09:15:00.123`, no zone) as ISO 8601 with its Z. */
const iso = (value: string) => {
  const text = value.replace(' ', 'T');
  return /(Z|[+-]\d\d:?\d\d)$/.test(text) ? text : `${text}Z`;
};

async function guard(ctx: ActionContext, action: 'archive.index' | 'product.restore' | 'product.purge' | 'category.restore'): Promise<Response | null> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  authorize(await ctx.auth.currentAdmin(), action);
  return null;
}

// GET /archive/products[?search=&page=]: archived products, most recently deleted first.
export async function archivedProducts(ctx: ActionContext): Promise<Response> {
  const denied = await guard(ctx, 'archive.index');
  if (denied) return denied;
  const page = positiveInt(ctx.params.page, 1);
  const search = stringParam(ctx.params.search)?.trim();
  let query = db()
    .from('products')
    .select('id, name, slug, category_id, image_file_url, deleted_at, deleted_by', { count: 'exact' })
    .not('deleted_at', 'is', null);
  if (search) query = query.ilike('name', `%${search}%`);
  const result = await query
    .order('deleted_at', { ascending: false })
    .order('id', { ascending: false })
    .range((page - 1) * PER_PAGE, page * PER_PAGE - 1);
  const rows = (check(result) ?? []) as (ArchivedRow & { slug: string | null; category_id: number; image_file_url: string | null })[];

  const categoryIds = [...new Set(rows.map((row) => row.category_id))];
  const categories = categoryIds.length
    ? (check(await db().from('categories').select('id, name, deleted_at').in('id', categoryIds)) as { id: number; name: string; deleted_at: string | null }[])
    : [];
  const byId = new Map(categories.map((category) => [category.id, category]));
  const admins = await adminNames(rows);
  return renderJson({
    products: rows.map((row) => ({
      id: row.id,
      name: row.name,
      image: row.image_file_url,
      category: byId.get(row.category_id)?.name ?? null,
      categoryDeleted: Boolean(byId.get(row.category_id)?.deleted_at),
      deletedAt: iso(row.deleted_at),
      deletedBy: row.deleted_by === null ? null : (admins.get(row.deleted_by) ?? null),
    })),
    pagination: pagination(page, PER_PAGE, result.count ?? rows.length),
  });
}

// GET /archive/categories[?search=&page=]: archived categories, most recently deleted first.
export async function archivedCategories(ctx: ActionContext): Promise<Response> {
  const denied = await guard(ctx, 'archive.index');
  if (denied) return denied;
  const page = positiveInt(ctx.params.page, 1);
  const search = stringParam(ctx.params.search)?.trim();
  let query = db().from('categories').select('id, name, description, image_url, deleted_at, deleted_by', { count: 'exact' }).not('deleted_at', 'is', null);
  if (search) query = query.ilike('name', `%${search}%`);
  const result = await query
    .order('deleted_at', { ascending: false })
    .order('id', { ascending: false })
    .range((page - 1) * PER_PAGE, page * PER_PAGE - 1);
  const rows = (check(result) ?? []) as (ArchivedRow & { description: string | null; image_url: string | null })[];
  const admins = await adminNames(rows);
  return renderJson({
    categories: rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      image: row.image_url,
      deletedAt: iso(row.deleted_at),
      deletedBy: row.deleted_by === null ? null : (admins.get(row.deleted_by) ?? null),
    })),
    pagination: pagination(page, PER_PAGE, result.count ?? rows.length),
  });
}

const refuse = (message: string) => renderJson({ message, errors: [message] }, 422);
const notFound = () => renderJson({ message: NOT_IN_DELETED, errors: [NOT_IN_DELETED] }, 404);

/** An archived product, by id; null when it isn't in Deleted items. */
async function archivedProduct<T>(id: number, columns: string): Promise<T | null> {
  const rows = check(await db().from('products').select(columns).eq('id', id).not('deleted_at', 'is', null).limit(1)) as T[];
  return rows[0] ?? null;
}

const restoreSteps: RestoreSteps = {
  archived: (id) => archivedProduct(id, 'id, name, category_id'),
  category: async (id) => {
    const rows = check(await db().from('categories').select('name, deleted_at').eq('id', id).limit(1)) as { name: string; deleted_at: string | null }[];
    return rows[0] ?? null;
  },
  restore: async (id) => {
    check(await db().from('products').update({ deleted_at: null, deleted_by: null }).eq('id', id));
  },
};

const purgeSteps: PurgeSteps = {
  archived: (id) => archivedProduct(id, 'id, name, image_file_public_id'),
  imageShared: (publicId, productId) => imageShared(publicId, { product: productId }),
  otherImages: async (productId) =>
    (check(await db().from('product_images').select('public_id').eq('product_id', productId).eq('is_cover', false)) as { public_id: string | null }[])
      .map((row) => row.public_id)
      .filter((value): value is string => Boolean(value)),
  destroyImage,
  purge: async (id) => check(await db().rpc('purge_archived_product', { p_product_id: id })) === true,
};

const answer = (result: ArchiveResult) =>
  result.ok ? renderJson({ message: result.message }) : renderJson({ message: result.message, errors: [result.message] }, result.status);

/** Restored products are back in the shop: their pages go to IndexNow (read after the response). */
function submitRestored(ids: number[]): void {
  if (ids.length > 0) submitProductChanges(async () => (await productPagesNow(ids)).map((page) => ({ before: null, after: page })));
}

// POST /products/:id/restore: back in the shop, sizes and image included. Its category must be live.
export async function restoreProduct(ctx: ActionContext): Promise<Response> {
  const denied = await guard(ctx, 'product.restore');
  if (denied) return denied;
  const result = await restoreArchivedProduct(rubyToI(ctx.params.id), restoreSteps);
  if (result.ok) submitRestored([result.id]);
  return answer(result);
}

// DELETE /archive/products/:id: an archived product, permanently, with its sizes and image.
export async function purgeProduct(ctx: ActionContext): Promise<Response> {
  const denied = await guard(ctx, 'product.purge');
  if (denied) return denied;
  return answer(await purgeArchivedProduct(rubyToI(ctx.params.id), purgeSteps));
}

// POST /archive/products/bulk {action: 'restore' | 'delete', ids: [...]}: each product in turn; the
// answer lists what happened to each, so a partial failure names the products that failed.
export async function bulkProducts(ctx: ActionContext): Promise<Response> {
  const action = ctx.params.action;
  if (action !== 'restore' && action !== 'delete') {
    const denied = await guard(ctx, 'archive.index');
    return denied ?? refuse('Choose to restore or to permanently delete the selected products.');
  }
  const denied = await guard(ctx, action === 'restore' ? 'product.restore' : 'product.purge');
  if (denied) return denied;
  const ids = bulkIds(ctx.params.ids);
  if (!ids) return refuse(`Select between 1 and ${MAX_BULK} deleted products.`);
  const report =
    action === 'restore'
      ? await runBulk(ids, (id) => restoreArchivedProduct(id, restoreSteps), 'restored')
      : await runBulk(ids, (id) => purgeArchivedProduct(id, purgeSteps), 'permanently deleted');
  if (action === 'restore') submitRestored(report.results.filter((result) => result.ok).map((result) => result.id));
  return renderJson(report);
}

// POST /categories/:id/restore: unless a live category has taken its name meanwhile.
export async function restoreCategory(ctx: ActionContext): Promise<Response> {
  const denied = await guard(ctx, 'category.restore');
  if (denied) return denied;
  const rows = check(await db().from('categories').select('id, name').eq('id', rubyToI(ctx.params.id)).not('deleted_at', 'is', null).limit(1)) as {
    id: number;
    name: string;
  }[];
  const category = rows[0];
  if (!category) return notFound();
  const taken = check(await db().from('categories').select('id').eq('name', category.name).is('deleted_at', null).limit(1)) ?? [];
  if (taken.length > 0) return refuse(`A category named “${category.name}” already exists. Rename or delete it first.`);
  check(await db().from('categories').update({ deleted_at: null, deleted_by: null }).eq('id', category.id));
  submitCategoryChanges([{ before: null, after: category.name }]);
  return renderJson({ message: `The category “${category.name}” is restored.` });
}
