import 'server-only';
import { randomBytes } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';

// Product and category images on Cloudinary; the database stores each image's URL and public id.

let configured = false;

/**
 * Credentials come from CLOUDINARY_CLOUD_NAME / _API_KEY / _API_SECRET, or from the SDK's own
 * CLOUDINARY_URL (which the SDK reads by itself; tests use its upload_prefix option to reach a local mock).
 */
function client() {
  if (!configured) {
    const settings: Record<string, string> = {};
    if (process.env.CLOUDINARY_CLOUD_NAME) settings.cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
    if (process.env.CLOUDINARY_API_KEY) settings.api_key = process.env.CLOUDINARY_API_KEY;
    if (process.env.CLOUDINARY_API_SECRET) settings.api_secret = process.env.CLOUDINARY_API_SECRET;
    cloudinary.config({ ...settings, secure: true });
    configured = true;
  }
  return cloudinary;
}

/** Whether uploads can work: the three CLOUDINARY_ variables, or the SDK's CLOUDINARY_URL, are set. */
export function cloudinaryConfigured(): boolean {
  if (process.env.CLOUDINARY_URL) return true;
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

/** CLOUDINARY_FOLDER, else bdh/production for production builds and bdh/development otherwise. */
export const cloudinaryFolder = () =>
  process.env.CLOUDINARY_FOLDER || `bdh/${process.env.NODE_ENV === 'production' ? 'production' : 'development'}`;

export interface StoredImage {
  url: string;
  publicId: string;
}

/** A random key of 28 lowercase base36 characters (the format the existing images use). */
function blobKey(): string {
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';
  return Array.from(randomBytes(28), (byte) => alphabet[byte % 36]).join('');
}

export async function uploadImage(file: File, contentType: string): Promise<StoredImage> {
  const data = Buffer.from(await file.arrayBuffer()).toString('base64');
  const result = await client().uploader.upload(`data:${contentType};base64,${data}`, {
    public_id: `${cloudinaryFolder()}/${blobKey()}`,
    resource_type: 'image',
  });
  return { url: result.secure_url, publicId: result.public_id };
}

/** Picture types a link may point to (as Cloudinary names them): the product form's JPEG, PNG, GIF and WebP. */
const LINK_FORMATS = ['jpg', 'png', 'gif', 'webp'];

/**
 * A picture on the web, from its link (the product workbook's Image URL): Cloudinary downloads it
 * itself, so the app never fetches an address it was given, and refuses anything that isn't a
 * picture of those types. `bytes` is the stored size, for the caller's limit.
 */
export async function uploadImageFromUrl(link: string): Promise<StoredImage & { bytes: number }> {
  const result = await client().uploader.upload(link, {
    public_id: `${cloudinaryFolder()}/${blobKey()}`,
    resource_type: 'image',
    allowed_formats: LINK_FORMATS,
  });
  return { url: result.secure_url, publicId: result.public_id, bytes: Number(result.bytes) || 0 };
}

export async function destroyImage(publicId: string): Promise<void> {
  const result = await client().uploader.destroy(publicId, { resource_type: 'image', invalidate: true });
  if (result?.result !== 'ok' && result?.result !== 'not found') {
    throw new Error(`Cloudinary destroy of ${publicId} answered ${JSON.stringify(result)}`);
  }
}
