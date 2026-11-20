import 'server-only';

// What the super admin does with an archived product in Deleted items: restore it, or delete it
// permanently with its sizes and image. A selection is handled one product at a time, each reported
// on its own. The steps that read and write are passed in (controllers/archive.ts), so these rules
// are unit-tested without a database or Cloudinary.

export interface ArchiveResult {
  id: number;
  /** null when the product isn't in Deleted items. */
  name: string | null;
  ok: boolean;
  /** The HTTP status of the single-product endpoint. */
  status: number;
  message: string;
}

export interface RestoreSteps {
  /** The archived product, or null when it isn't in Deleted items. */
  archived(id: number): Promise<{ id: number; name: string; category_id: number } | null>;
  category(id: number): Promise<{ name: string; deleted_at: string | null } | null>;
  restore(id: number): Promise<void>;
}

export interface PurgeSteps {
  /** The archived product, or null when it isn't in Deleted items. */
  archived(id: number): Promise<{ id: number; name: string; image_file_public_id: string | null } | null>;
  /** Whether another product (archived ones too) or a category uses the same Cloudinary image. */
  imageShared(publicId: string, productId: number): Promise<boolean>;
  /** Its other pictures' Cloudinary ids (product_images besides the cover), added after the port. */
  otherImages(productId: number): Promise<string[]>;
  destroyImage(publicId: string): Promise<void>;
  /** purge_archived_product: false when the product is no longer archived. */
  purge(id: number): Promise<boolean>;
}

export const NOT_IN_DELETED = 'This item is not in Deleted items.';

const quoted = (text: string) => `“${text}”`;

export async function restoreArchivedProduct(id: number, steps: RestoreSteps): Promise<ArchiveResult> {
  const product = await steps.archived(id);
  if (!product) return { id, name: null, ok: false, status: 404, message: NOT_IN_DELETED };
  // Its category must be live.
  const category = await steps.category(product.category_id);
  if (category?.deleted_at) {
    return {
      id,
      name: product.name,
      ok: false,
      status: 422,
      message: `Restore the category ${quoted(category.name)} first: ${quoted(product.name)} belongs to it.`,
    };
  }
  await steps.restore(product.id);
  return { id, name: product.name, ok: true, status: 200, message: `${quoted(product.name)} is back in the shop.` };
}

/**
 * The image goes first: if Cloudinary refuses, nothing is deleted and the product stays in Deleted
 * items with its image, to be tried again (an image is never left behind without its product). An
 * image another product or a category also uses is kept. A restore never touches the image.
 */
export async function purgeArchivedProduct(id: number, steps: PurgeSteps, log: (...details: unknown[]) => void = console.error): Promise<ArchiveResult> {
  const product = await steps.archived(id);
  if (!product) return { id, name: null, ok: false, status: 404, message: NOT_IN_DELETED };
  const name = quoted(product.name);
  // Its cover, then its other pictures; each is kept when another record shows it.
  const publicIds = [...new Set([product.image_file_public_id, ...(await steps.otherImages(product.id))])].filter((value): value is string => Boolean(value));
  for (const publicId of publicIds) {
    if (await steps.imageShared(publicId, product.id)) continue;
    try {
      await steps.destroyImage(publicId);
    } catch (error) {
      log('[backend] could not delete image', publicId, error);
      return {
        id,
        name: product.name,
        ok: false,
        status: 502,
        message: `${name} was not deleted: its image couldn't be removed from image storage. Nothing was changed. Please try again.`,
      };
    }
  }
  if (!(await steps.purge(product.id))) {
    return { id, name: product.name, ok: false, status: 409, message: `${name} is no longer in Deleted items.` };
  }
  return { id, name: product.name, ok: true, status: 200, message: `${name} is permanently deleted.` };
}

/** The most products one request acts on (Deleted items shows 20 a page). */
export const MAX_BULK = 100;

/** The ids of a bulk request: positive whole numbers, without repeats; null when the list isn't one. */
export function bulkIds(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const ids: number[] = [];
  for (const entry of value) {
    const id = typeof entry === 'string' && /^\d+$/.test(entry.trim()) ? Number(entry) : entry;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return null;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids.length > MAX_BULK ? null : ids;
}

export interface BulkReport {
  message: string;
  succeeded: number;
  failed: number;
  results: Omit<ArchiveResult, 'status'>[];
}

/**
 * Runs `one` for each id in turn. A failure (a refusal, or an error thrown along the way) is reported
 * with its product and the others still run.
 */
export async function runBulk(
  ids: number[],
  one: (id: number) => Promise<ArchiveResult>,
  /** What happened to each product that succeeded: "restored", "permanently deleted". */
  done: string,
  log: (...details: unknown[]) => void = console.error,
): Promise<BulkReport> {
  const results: BulkReport['results'] = [];
  for (const id of ids) {
    try {
      const result = await one(id);
      results.push({ id: result.id, name: result.name, ok: result.ok, message: result.message });
    } catch (error) {
      log('[backend] bulk archive action failed for product', id, error);
      results.push({ id, name: null, ok: false, message: `Product ${id} could not be changed. Please try again.` });
    }
  }
  const succeeded = results.filter((result) => result.ok).length;
  const failed = results.length - succeeded;
  const message =
    succeeded === 0
      ? `No products ${done}: ${failed} failed.`
      : `${succeeded} ${succeeded === 1 ? 'product' : 'products'} ${done}${failed > 0 ? `, ${failed} failed` : ''}.`;
  return { message, succeeded, failed, results };
}
