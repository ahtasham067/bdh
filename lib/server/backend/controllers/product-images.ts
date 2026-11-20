import 'server-only';
import { MAX_PRODUCT_IMAGE_BYTES, MAX_PRODUCT_IMAGES, PRODUCT_IMAGE_MESSAGES, PRODUCT_IMAGE_TYPES } from '@/lib/product-images';
import { productPage, submitProductChanges } from '@/lib/server/indexnow';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import { authorize, requireAdmin } from '../auth';
import { check, db } from '../data';
import { NotAuthorized, renderJson } from '../http';
import { productImages } from '../product-gallery';
import { purgeLater, purgeUnlessShared, sniffedContentType, storeImage } from '../images';
import type { ActionContext } from '../router';
import type { ProductRow } from '../serializers';
import { findProduct } from './products';

// A product's pictures (added after the port; lib/product-images.ts, migration 20261119000001): the
// admin's product form lists them, adds one per request (Vercel's body limit), sets the cover and
// deletes. Whoever may edit the product may do this (product.update); the database functions check the
// same right again, keep at most 5 and exactly one cover, and mirror the cover to the product.

const invalid = (message: string) => renderJson({ message, errors: [message] }, 422);

/** A database refusal as the API answers it: the limit, the right, a picture that is gone. */
function refusal(error: { code?: string; message: string }): Response {
  if (error.code === '23514') return invalid(PRODUCT_IMAGE_MESSAGES.limit);
  if (error.code === '42501') throw new NotAuthorized();
  if (error.code === 'P0002') return renderJson({ message: PRODUCT_IMAGE_MESSAGES.notFound, errors: [PRODUCT_IMAGE_MESSAGES.notFound] }, 404);
  throw new Error(`${error.code} ${error.message}`);
}

/** The product the URL names, for an admin allowed to edit it (archived products are not found). */
async function editable(ctx: ActionContext): Promise<{ product: ProductRow; adminId: number } | Response> {
  const denied = await requireAdmin(ctx.auth);
  if (denied) return denied;
  const product = await findProduct(ctx.params.id);
  const admin = await ctx.auth.currentAdmin();
  authorize(admin, 'product.update');
  return { product, adminId: admin!.id };
}

/**
 * The pictures, and a product from the old site's picture (its Rails `image` path) while it has no
 * others: the shop shows it as the cover, and it stays picture 1 when one is added (product_image_add).
 */
async function answer(product: ProductRow): Promise<Response> {
  const images = await productImages(product.id);
  const legacy = images.length === 0 && product.image ? { legacyImage: product.image } : {};
  return renderJson({ images, max: MAX_PRODUCT_IMAGES, ...legacy });
}

/** The product page changes with its pictures: search engines hear of it after the response. */
async function announce(product: ProductRow): Promise<void> {
  const updated = check(await db().from('products_api').select('*').eq('id', product.id).single()) as ProductRow;
  submitProductChanges([{ before: productPage(product), after: productPage(updated) }]);
}

// GET /products/:id/images
export async function index(ctx: ActionContext): Promise<Response> {
  const found = await editable(ctx);
  if (found instanceof Response) return found;
  return answer(found.product);
}

// POST /products/:id/images (multipart `image`): one picture, after the others (the cover when first).
export async function create(ctx: ActionContext): Promise<Response> {
  const found = await editable(ctx);
  if (found instanceof Response) return found;
  const { product, adminId } = found;
  const file = ctx.params.image;
  if (!(file instanceof File) || file.size === 0) return invalid(PRODUCT_IMAGE_MESSAGES.missing);
  // Judged by its bytes alone: a renamed file of another kind is refused.
  const contentType = await sniffedContentType(file);
  if (!contentType || !(PRODUCT_IMAGE_TYPES as readonly string[]).includes(contentType)) return invalid(PRODUCT_IMAGE_MESSAGES.type);
  if (file.size > MAX_PRODUCT_IMAGE_BYTES) return invalid(PRODUCT_IMAGE_MESSAGES.size);
  // Full already: say so before uploading anything (the database refuses a sixth one anyway).
  if ((await productImages(product.id)).length >= MAX_PRODUCT_IMAGES) return invalid(PRODUCT_IMAGE_MESSAGES.limit);

  const stored = await storeImage({ kind: 'attach', file, contentType });
  const { data, error } = await db().rpc('product_image_add', {
    p_admin_id: adminId,
    p_product_id: product.id,
    p_url: stored!.url,
    p_public_id: stored!.publicId,
  });
  if (error) {
    purgeLater(stored!.publicId);
    return refusal(error);
  }
  await announce(product);
  const images = await productImages(product.id);
  return renderJson({ image: images.find((image) => image.id === Number(data)) ?? null, images, max: MAX_PRODUCT_IMAGES }, 201);
}

// PUT /products/:id/images/:image_id/cover
export async function setCover(ctx: ActionContext): Promise<Response> {
  const found = await editable(ctx);
  if (found instanceof Response) return found;
  const { product, adminId } = found;
  const { error } = await db().rpc('product_image_set_cover', { p_admin_id: adminId, p_product_id: product.id, p_image_id: rubyToI(ctx.params.image_id) });
  if (error) return refusal(error);
  await announce(product);
  return answer(product);
}

// DELETE /products/:id/images/:image_id: the next picture becomes the cover when this one was it; the
// file goes from Cloudinary after the response unless another record still shows it.
export async function destroy(ctx: ActionContext): Promise<Response> {
  const found = await editable(ctx);
  if (found instanceof Response) return found;
  const { product, adminId } = found;
  const { data, error } = await db().rpc('product_image_delete', { p_admin_id: adminId, p_product_id: product.id, p_image_id: rubyToI(ctx.params.image_id) });
  if (error) return refusal(error);
  if (typeof data === 'string' && data) purgeUnlessShared(data, { product: product.id });
  await announce(product);
  return answer(product);
}
