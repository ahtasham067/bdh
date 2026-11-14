import 'server-only';

// The product pictures embedded in the exported workbook: a small thumbnail of each, asked from
// Cloudinary (which resizes it), so the file stays light enough to import again. Only Cloudinary's
// delivery host is contacted; any other link (or one that fails) is reported as not added.

export interface SheetPicture {
  buffer: Buffer;
  extension: 'jpeg' | 'png';
}

export interface SheetPictures {
  /** The thumbnails, by the picture link the file shows. */
  pictures: Map<string, SheetPicture>;
  /** The links whose picture couldn't be added. */
  missing: Set<string>;
}

/** Thumbnails stop being added past this total, so the exported file can still be imported (4 MB). */
export const PICTURES_MAX_BYTES = 2.5 * 1024 * 1024;
const PICTURE_MAX_BYTES = 300 * 1024;
const CONCURRENCY = 6;
const TIMEOUT_MS = 8_000;
const TOTAL_TIMEOUT_MS = 60_000;
/**
 * A square thumbnail on white (the picture keeps its shape inside it), always JPEG (Excel shows JPEG
 * and PNG, not WebP or AVIF), at twice the size it is shown, so it stays sharp when zoomed in.
 */
const THUMBNAIL = 'c_pad,b_white,w_240,h_240,f_jpg,q_75';
const CLOUDINARY_UPLOAD = /^https:\/\/res\.cloudinary\.com(\/[^/]+\/image\/upload\/.+)$/;

/**
 * The thumbnail address of a Cloudinary picture, or null for any other link. `origin` replaces
 * Cloudinary's host (CLOUDINARY_DELIVERY_ORIGIN, set by the test stack only, which serves its own).
 */
export function thumbnailUrl(link: string, origin = process.env.CLOUDINARY_DELIVERY_ORIGIN): string | null {
  const match = CLOUDINARY_UPLOAD.exec(link);
  if (!match) return null;
  const path = match[1].replace(/\/image\/upload\//, `/image/upload/${THUMBNAIL}/`);
  return `${origin || 'https://res.cloudinary.com'}${path}`;
}

function pictureType(bytes: Uint8Array): SheetPicture['extension'] | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte)) return 'png';
  return null;
}

/** Fetches the thumbnail of every link, a few at a time; what can't be fetched (or doesn't fit) is missing. */
export async function fetchSheetPictures(links: string[], fetchImpl: typeof fetch = fetch): Promise<SheetPictures> {
  const pictures = new Map<string, SheetPicture>();
  const missing = new Set<string>();
  const queue = [...new Set(links)];
  const deadline = AbortSignal.timeout(TOTAL_TIMEOUT_MS);
  let total = 0;

  const fetchOne = async (link: string): Promise<SheetPicture | null> => {
    const url = thumbnailUrl(link);
    if (!url || deadline.aborted) return null;
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.any([deadline, AbortSignal.timeout(TIMEOUT_MS)]) });
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      const extension = pictureType(buffer);
      return extension && buffer.length <= PICTURE_MAX_BYTES ? { buffer, extension } : null;
    } catch {
      return null;
    }
  };

  const worker = async () => {
    for (let link = queue.shift(); link !== undefined; link = queue.shift()) {
      const picture = await fetchOne(link);
      if (picture && total + picture.buffer.length <= PICTURES_MAX_BYTES) {
        total += picture.buffer.length;
        pictures.set(link, picture);
      } else {
        missing.add(link);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  return { pictures, missing };
}
