import 'server-only';
import { after } from 'next/server';
import { cloudinaryConfigured, destroyImage, uploadImage, type StoredImage } from '@/lib/server/cloudinary';
import { check, db } from './data';
import { HttpException, Unprocessable, type Params } from './http';
import type { Errors } from './model';

// has_one_attached as the Rails models use it: validation of the new file, upload on save, and the
// old file purged once the change is saved.

export type AttachmentChange = { kind: 'none' } | { kind: 'remove' } | { kind: 'attach'; file: File; contentType: string };

const MAGIC: Array<[type: string, test: (bytes: Uint8Array, text: string) => boolean]> = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/png', (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => b[i] === byte)],
  ['image/gif', (_, t) => t.startsWith('GIF87a') || t.startsWith('GIF89a')],
  ['image/webp', (_, t) => t.startsWith('RIFF') && t.slice(8, 12) === 'WEBP'],
  ['image/bmp', (_, t) => t.startsWith('BM')],
  ['image/tiff', (_, t) => t.startsWith('II*\0') || t.startsWith('MM\0*')],
  ['image/avif', (_, t) => t.slice(4, 12) === 'ftypavif'],
  ['image/heic', (_, t) => /^ftyphei[cx]/.test(t.slice(4, 12))],
  ['application/pdf', (_, t) => t.startsWith('%PDF')],
  ['application/zip', (_, t) => t.startsWith('PK\x03\x04')],
  ['image/svg+xml', (_, t) => /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(t)],
];

const BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
};

/** The type a file's first bytes show, or null: no trust in its name or declared type (added after the port). */
export async function sniffedContentType(file: File): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  const detected = MAGIC.find(([, test]) => test(head, Buffer.from(head).toString('latin1')));
  return detected ? detected[0] : null;
}

/**
 * Active Storage identifies uploads with Marcel: magic bytes win, then the declared type, then the
 * file name. Only whether the result is in a model's allowed list matters here.
 */
export async function identifyContentType(file: File): Promise<string> {
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  const text = Buffer.from(head).toString('latin1');
  const detected = MAGIC.find(([, test]) => test(head, text));
  if (detected) return detected[0];
  const declared = file.type.split(';')[0].trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream') return declared;
  const extension = /\.([^.]+)$/.exec(file.name)?.[1]?.toLowerCase();
  return (extension && BY_EXTENSION[extension]) || 'application/octet-stream';
}

/** `record.image = params[...]`: nil or "" detaches, a file attaches; Rack turns an unselected file field into nil. */
export async function attachmentChange(permitted: Params, key: string): Promise<AttachmentChange> {
  if (!(key in permitted)) return { kind: 'none' };
  const value = permitted[key];
  if (value === null || value === '' || (value instanceof File && value.name === '' && value.size === 0)) return { kind: 'remove' };
  if (value instanceof File) return { kind: 'attach', file: value, contentType: await identifyContentType(value) };
  // Rails treats any other string as a signed blob id and fails to verify it.
  throw new HttpException(500, `${key} is not a file`);
}

// Vercel refuses request bodies over 4.5 MB before they reach the app, so uploads stop at 4 MB (F-15),
// where the app still answers with its own message.
const MAX_BYTES = 4 * 1024 * 1024;

/** The models' image validations (messages as written in product.rb / category.rb). */
export function validateImage(errors: Errors, attribute: string, change: AttachmentChange, allowed: readonly string[]): void {
  if (change.kind !== 'attach') return;
  if (!allowed.includes(change.contentType)) {
    errors.add(attribute, 'JPEG and PNG files can be uploaded');
    return;
  }
  if (change.file.size > MAX_BYTES) errors.add(attribute, 'should be less than 4MB');
}

/** A picture that couldn't be uploaded (added after the port): a 422 with a message, not a 500. */
export class ImageUploadFailed extends Unprocessable {}

// Written for the admin: lib/client/errors.ts passes it through as it is (no service names, which it
// treats as technical). The server log says what is missing (the CLOUDINARY_ variables).
export const IMAGE_STORAGE_NOT_SET_UP =
  "The picture can't be uploaded: picture storage isn't set up on this site yet. Save without the picture, or ask your developer to set it up.";
export const IMAGE_UPLOAD_FAILED = "The picture couldn't be uploaded. Please try again, or save without the picture.";

/**
 * Uploads a new picture before the record is saved, so a failed upload saves nothing; the person is
 * told why instead of getting a server error.
 */
export async function storeImage(change: AttachmentChange): Promise<StoredImage | null> {
  if (change.kind !== 'attach') return null;
  if (!cloudinaryConfigured()) {
    console.error('[images] upload refused: CLOUDINARY_CLOUD_NAME / _API_KEY / _API_SECRET (or CLOUDINARY_URL) are not set');
    throw new ImageUploadFailed(IMAGE_STORAGE_NOT_SET_UP);
  }
  try {
    return await uploadImage(change.file, change.contentType);
  } catch (error) {
    console.error('[images] upload failed:', error);
    throw new ImageUploadFailed(IMAGE_UPLOAD_FAILED);
  }
}

/** Active Storage purged replaced and deleted files after the change; so does this, after the response. */
export function purgeLater(publicId: string | null | undefined): void {
  if (!publicId) return;
  runAfterResponse(publicId, () => destroyImage(publicId));
}

/** The product, category or brand an image belonged to: it doesn't count as another user of the image. */
export type ImageOwner = { product: number } | { category: number } | { brand: number };

/** Whether another product (archived ones too), a category or a brand uses the same Cloudinary image. */
export async function imageShared(publicId: string, owner: ImageOwner): Promise<boolean> {
  let products = db().from('products').select('id').eq('image_file_public_id', publicId);
  // A product's other pictures (product_images, added after the port) count too.
  let gallery = db().from('product_images').select('id').eq('public_id', publicId);
  let categories = db().from('categories').select('id').eq('image_public_id', publicId);
  let brands = db().from('brands').select('id').eq('image_public_id', publicId);
  if ('product' in owner) {
    products = products.neq('id', owner.product);
    gallery = gallery.neq('product_id', owner.product);
  } else if ('category' in owner) categories = categories.neq('id', owner.category);
  else brands = brands.neq('id', owner.brand);
  const results = await Promise.all([products.limit(1), gallery.limit(1), categories.limit(1), brands.limit(1)]);
  return results.some((rows) => (check(rows) ?? []).length > 0);
}

/**
 * A replaced or removed image, deleted after the response unless another product or a category
 * still shows it (an image is never taken from under another record).
 */
export function purgeUnlessShared(publicId: string | null | undefined, owner: ImageOwner): void {
  if (!publicId) return;
  runAfterResponse(publicId, async () => {
    if (!(await imageShared(publicId, owner))) await destroyImage(publicId);
  });
}

function runAfterResponse(publicId: string, task: () => Promise<void>): void {
  const run = () => task().catch((error: unknown) => console.error('[backend] could not delete image', publicId, error));
  try {
    after(run);
  } catch {
    // Outside a request (scripts, tests).
    void run();
  }
}
