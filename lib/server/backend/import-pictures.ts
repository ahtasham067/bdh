import type { ImportError } from './product-sheet';

// The new pictures of a product import (Image Changed = Yes), uploaded before anything is written:
// all of them, or, if one fails, none (the ones already uploaded are deleted again), so a product is
// never left with a half-done change. The steps that reach Cloudinary are passed in
// (controllers/imports.ts), so these rules are unit-tested without it.

/** The largest picture a link may give, as for an upload in the product form. */
export const MAX_PICTURE_BYTES = 4 * 1024 * 1024;
const CONCURRENCY = 4;

export interface PictureJob {
  /** Which change the picture is for (its index in the plan). */
  key: number;
  /** The first row giving the link, for the error list. */
  row: number;
  /** The link in the file. */
  source: string;
}

export interface UploadedPicture {
  url: string;
  publicId: string;
}

export interface PictureSteps {
  upload(link: string): Promise<UploadedPicture & { bytes: number }>;
  destroy(publicId: string): Promise<void>;
}

const shown = (link: string) => (link.length > 80 ? `${link.slice(0, 80)}…` : link);

/** Why Cloudinary refused a link, in the admin's words. */
export function pictureProblem(link: string, error: unknown): string {
  const details = error as { message?: unknown; error?: { message?: unknown } } | null;
  const message = String(details?.message ?? details?.error?.message ?? '');
  // Cloudinary's words, e.g. "Image file format svg not allowed", "Resource not found - Error in loading
  // https://… - HTML response" (a web page), "Resource not found - https://…".
  const reason = /html response/i.test(message)
    ? ' (the link opens a web page, not a picture)'
    : /format|invalid image|not allowed/i.test(message)
      ? ' (it isn’t a JPG, PNG, GIF or WebP picture)'
      : /not found|404/i.test(message)
        ? ' (nothing was found at that link)'
        : '';
  return `The picture at “${shown(link)}” couldn't be loaded${reason}. Use a direct link to a JPG, PNG, GIF or WebP picture (the address usually ends in .jpg or .png).`;
}

export async function uploadPictures(
  jobs: PictureJob[],
  steps: PictureSteps,
  log: (...details: unknown[]) => void = console.error,
): Promise<{ uploaded: Map<number, UploadedPicture>; errors: ImportError[] }> {
  const uploaded = new Map<number, UploadedPicture>();
  const errors: ImportError[] = [];
  const queue = [...jobs];
  const worker = async () => {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
      try {
        const picture = await steps.upload(job.source);
        uploaded.set(job.key, { url: picture.url, publicId: picture.publicId });
        if (picture.bytes > MAX_PICTURE_BYTES) {
          errors.push({ row: job.row, message: `The picture at “${shown(job.source)}” is larger than 4 MB. Use a smaller picture.` });
        }
      } catch (error) {
        log('[backend] could not upload picture', job.source, error);
        errors.push({ row: job.row, message: pictureProblem(job.source, error) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  if (errors.length === 0) return { uploaded, errors };

  // One failed: none is kept.
  await Promise.all(
    [...uploaded.values()].map((picture) =>
      steps.destroy(picture.publicId).catch((error: unknown) => log('[backend] could not delete image', picture.publicId, error)),
    ),
  );
  return { uploaded: new Map(), errors: errors.sort((a, b) => (a.row ?? 0) - (b.row ?? 0)) };
}
