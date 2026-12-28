'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Star, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { inkButton } from '@/components/ink/button';
import { Notice } from '@/components/ink/notice';
import { authFetch } from '@/lib/client/auth-session';
import { errorMessage, thrownErrorMessage } from '@/lib/client/errors';
import { uploadWithProgress } from '@/lib/client/upload';
import { cloudinaryUrl } from '@/lib/images';
import { MAX_PRODUCT_IMAGES, PRODUCT_IMAGE_ACCEPT, productImageProblem, type ProductImage } from '@/lib/product-images';
import { cn } from '@/lib/utils';

// The product form's pictures (lib/product-images.ts): up to 5, one the cover (what cards, the cart and
// orders show), the others in upload order. On an edit every change is saved at once through
// /api/products/:id/images; on a new product the chosen files wait (with their previews) and are
// uploaded, cover first, right after the product is created (uploadPendingImages).
//
// Pictures go up one at a time, on an edit (in the order chosen) as on a new product (cover first). Each answer lists
// every picture stored so far, which replaces the list shown: with two uploads at once, an answer could
// already hold the other one's picture while it still counted as uploading (the count too high, a file
// refused for want of room), or an older answer could arrive last and hide a stored picture. For the
// same reason the cover and delete buttons wait while pictures upload, and adding waits for a change.

/** A file chosen on a new product, waiting for the product to exist. */
export interface PendingImage {
  key: string;
  file: File;
  preview: string;
  isCover: boolean;
}

/** A file on its way up (or refused): its preview, progress and, when it failed, why. */
interface Upload {
  key: string;
  name: string;
  preview: string;
  /** False while it waits for the uploads chosen before it. */
  started: boolean;
  progress: number;
  error: string | null;
}

const UPLOAD = { action: 'upload this picture' };
const LOAD = { action: 'load the pictures' };

let counter = 0;
const nextKey = () => `picture-${Date.now()}-${counter++}`;

/** Uploads the pending pictures of a new product, cover first; the files that failed, with why. */
export async function uploadPendingImages(
  productId: number,
  pending: PendingImage[],
  onProgress: (key: string, fraction: number) => void,
): Promise<{ name: string; error: string }[]> {
  const ordered = [...pending].sort((a, b) => Number(b.isCover) - Number(a.isCover));
  const failed: { name: string; error: string }[] = [];
  for (const entry of ordered) {
    const body = new FormData();
    body.append('image', entry.file);
    try {
      const result = await uploadWithProgress('admin', `/api/products/${productId}/images`, body, (fraction) => onProgress(entry.key, fraction));
      if (result.status !== 201) failed.push({ name: entry.file.name, error: errorMessage(result.status, result.data, UPLOAD) });
    } catch (failure) {
      failed.push({ name: entry.file.name, error: thrownErrorMessage(failure, UPLOAD) });
    }
  }
  return failed;
}

function Tile({ src, alt, cover, children }: { src: string; alt: string; cover: boolean; children?: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-2">
      <div className="relative aspect-square overflow-hidden rounded-[12px] border border-line bg-tint-stone">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className="size-full object-cover" />
        {cover && <span className="absolute left-2 top-2 rounded-full bg-brand px-2.5 py-[3px] text-[12px] font-bold text-on-brand">Cover</span>}
      </div>
      {children}
    </li>
  );
}

export function ProductImagesField({
  productId,
  pending,
  onPendingChange,
  uploading = {},
}: {
  /** The product being edited; null for a new one (its files wait in `pending`). */
  productId: number | null;
  pending: PendingImage[];
  onPendingChange: (pending: PendingImage[]) => void;
  /** A new product's upload progress after Save, by pending key. */
  uploading?: Record<string, number>;
}) {
  // One per form: the file input keeps a fixed id for the tests and the label.
  const inputId = 'product-images';
  const input = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<ProductImage[]>([]);
  // The old site's picture of a product with no others (the shop shows it as the cover).
  const [legacy, setLegacy] = useState<string | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [loading, setLoading] = useState(productId !== null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  // The uploads waiting their turn: each starts when the one before has answered (or failed).
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (productId === null) return;
    let active = true;
    (async () => {
      try {
        const response = await authFetch('admin', `/api/products/${productId}/images`);
        const data = await response.json().catch(() => null);
        if (!active) return;
        if (!response.ok) setProblem(errorMessage(response.status, data, LOAD));
        else {
          setImages(Array.isArray(data?.images) ? data.images : []);
          setLegacy(typeof data?.legacyImage === 'string' ? data.legacyImage : null);
        }
      } catch (failure) {
        if (active) setProblem(thrownErrorMessage(failure, LOAD));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [productId]);

  const inFlight = uploads.filter((upload) => upload.error === null).length;
  const shownLegacy = images.length === 0 ? legacy : null;
  const count = productId === null ? pending.length : images.length + inFlight + (shownLegacy ? 1 : 0);
  const full = count >= MAX_PRODUCT_IMAGES;
  const uploadsPending = inFlight > 0;

  const addFiles = (files: File[]) => {
    // A refused file (its type or size) takes no room: only the files that can be added are counted.
    const room = MAX_PRODUCT_IMAGES - count;
    const valid = files.filter((file) => !productImageProblem(file));
    const roomProblem =
      valid.length > room ? `A product can have at most ${MAX_PRODUCT_IMAGES} pictures: ${room === 0 ? 'none' : `only ${room}`} more can be added.` : '';
    const kept = valid.slice(0, Math.max(room, 0));
    if (productId === null) {
      // Both said when both apply: a refused file, and good ones left out for want of room.
      const refused = files.map((file) => productImageProblem(file)).find(Boolean) ?? '';
      setProblem([roomProblem, refused].filter(Boolean).join(' '));
      const added = kept.map((file, index) => ({ key: nextKey(), file, preview: URL.createObjectURL(file), isCover: pending.length === 0 && index === 0 }));
      onPendingChange([...pending, ...added]);
      return;
    }
    setProblem(roomProblem);
    // Every file shows at once, in the order chosen (a refused one with why); the others go up in turn.
    const accepted = new Set(kept);
    const entries: Upload[] = [];
    for (const file of files) {
      const refused = productImageProblem(file);
      if (!refused && !accepted.has(file)) continue;
      const entry = { key: nextKey(), name: file.name, preview: URL.createObjectURL(file), started: false, progress: 0, error: refused };
      entries.push(entry);
      if (!refused) queue.current = queue.current.then(() => upload(file, entry.key, entry.preview)).catch(() => undefined);
    }
    setUploads((list) => [...list, ...entries]);
  };

  const upload = async (file: File, key: string, preview: string) => {
    const body = new FormData();
    body.append('image', file);
    const progress = (fraction: number) => setUploads((list) => list.map((entry) => (entry.key === key ? { ...entry, progress: fraction } : entry)));
    setUploads((list) => list.map((entry) => (entry.key === key ? { ...entry, started: true } : entry)));
    try {
      const result = await uploadWithProgress('admin', `/api/products/${productId}/images`, body, progress);
      const data = result.data as { images?: ProductImage[] } | null;
      if (result.status === 201 && Array.isArray(data?.images)) {
        setImages(data.images);
        setLegacy(null);
        setUploads((list) => list.filter((entry) => entry.key !== key));
        URL.revokeObjectURL(preview);
      } else {
        setUploads((list) => list.map((entry) => (entry.key === key ? { ...entry, error: errorMessage(result.status, result.data, UPLOAD) } : entry)));
      }
    } catch (failure) {
      setUploads((list) => list.map((entry) => (entry.key === key ? { ...entry, error: thrownErrorMessage(failure, UPLOAD) } : entry)));
    }
  };

  const change = async (image: ProductImage, method: 'PUT' | 'DELETE') => {
    const action = { action: method === 'PUT' ? 'make this picture the cover' : 'delete this picture' };
    setBusy(image.id);
    setProblem('');
    try {
      const response = await authFetch('admin', `/api/products/${productId}/images/${image.id}${method === 'PUT' ? '/cover' : ''}`, { method });
      const data = await response.json().catch(() => null);
      if (!response.ok) setProblem(errorMessage(response.status, data, action));
      else if (Array.isArray(data?.images)) {
        setImages(data.images);
        setLegacy(typeof data?.legacyImage === 'string' ? data.legacyImage : null);
      }
    } catch (failure) {
      setProblem(thrownErrorMessage(failure, action));
    } finally {
      setBusy(null);
    }
  };

  const setPendingCover = (key: string) => onPendingChange(pending.map((entry) => ({ ...entry, isCover: entry.key === key })));
  const removePending = (key: string) => {
    const removed = pending.find((entry) => entry.key === key);
    if (removed) URL.revokeObjectURL(removed.preview);
    const left = pending.filter((entry) => entry.key !== key);
    if (left.length > 0 && !left.some((entry) => entry.isCover)) left[0] = { ...left[0], isCover: true };
    onPendingChange(left);
  };

  // The name starts with the visible words (label in name), then the picture's number.
  const coverButton = (onClick: () => void, disabled: boolean, number: number) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={`Set as cover: picture ${number}`}
      className={inkButton({ tone: 'control', size: 'card', className: 'px-3' })}
    >
      <Star size={16} aria-hidden="true" />
      Set as cover
    </button>
  );

  return (
    <section aria-labelledby={`${inputId}-title`} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={`${inputId}-title`} className="text-[15px] font-bold text-ink">
          Pictures
        </h3>
        <span className="text-[14px] text-ink-muted" aria-live="polite">
          {count} of {MAX_PRODUCT_IMAGES} pictures
        </span>
      </div>
      <p className="text-[14px] text-ink-muted">
        Optional. JPEG, PNG or WebP, up to 4 MB each. The cover is what cards, the cart and orders show; the product page shows them all.
        {productId !== null && ' Pictures are saved as soon as you add, delete or choose the cover.'}
      </p>
      {problem && <Notice tone="error">{problem}</Notice>}
      {loading ? (
        <p className="text-[14px] text-ink-muted">Loading the pictures…</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-label="Product pictures">
          {productId === null
            ? pending.map((entry, index) => (
                <Tile key={entry.key} src={entry.preview} alt={`Picture ${index + 1}: ${entry.file.name}`} cover={entry.isCover}>
                  {uploading[entry.key] !== undefined && <UploadBar fraction={uploading[entry.key]} name={entry.file.name} />}
                  {!entry.isCover && coverButton(() => setPendingCover(entry.key), false, index + 1)}
                  <button
                    type="button"
                    onClick={() => removePending(entry.key)}
                    aria-label={`Remove picture ${index + 1}`}
                    className={inkButton({ tone: 'control', size: 'card', className: 'px-3 text-sale' })}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    Remove
                  </button>
                </Tile>
              ))
            : shownLegacy && (
                <Tile src={shownLegacy} alt="Picture 1, the cover (from the old website)" cover>
                  <p className="text-[13px] text-ink-muted">From the old website. It stays picture 1 when you add more.</p>
                </Tile>
              )}
          {productId !== null &&
            images.map((image, index) => (
              <Tile key={image.id} src={cloudinaryUrl(image.url, 320)} alt={`Picture ${index + 1}${image.isCover ? ', the cover' : ''}`} cover={image.isCover}>
                {!image.isCover && coverButton(() => change(image, 'PUT'), busy !== null || uploadsPending, index + 1)}
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button
                      type="button"
                      disabled={busy !== null || uploadsPending}
                      aria-label={`Delete picture ${index + 1}`}
                      className={inkButton({ tone: 'control', size: 'card', className: 'px-3 text-sale' })}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      Delete
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogTitle>Delete this picture?</AlertDialogTitle>
                    <AlertDialogDescription>
                      It is removed from the product{image.isCover ? ', and the next picture becomes the cover' : ''}.
                    </AlertDialogDescription>
                    <div className="flex justify-end gap-3">
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => change(image, 'DELETE')} className="bg-sale hover:bg-sale-hover">
                        Delete
                      </AlertDialogAction>
                    </div>
                  </AlertDialogContent>
                </AlertDialog>
              </Tile>
            ))}
          {uploads.map((entry) => (
            <Tile key={entry.key} src={entry.preview} alt={`${entry.started || entry.error ? 'Uploading' : 'Waiting to upload'} ${entry.name}`} cover={false}>
              {entry.error ? (
                <>
                  <p role="alert" className="text-[13px] font-bold text-sale">
                    {entry.name}: {entry.error}
                  </p>
                  <button
                    type="button"
                    onClick={() => setUploads((list) => list.filter((item) => item.key !== entry.key))}
                    className={inkButton({ tone: 'control', size: 'card', className: 'px-3' })}
                  >
                    Dismiss
                  </button>
                </>
              ) : entry.started ? (
                <UploadBar fraction={entry.progress} name={entry.name} />
              ) : (
                <p className="text-[12px] text-ink-muted">Waiting to upload</p>
              )}
            </Tile>
          ))}
        </ul>
      )}
      <div>
        <input
          ref={input}
          id={inputId}
          type="file"
          multiple
          accept={PRODUCT_IMAGE_ACCEPT}
          disabled={full || loading || busy !== null}
          onChange={(event) => {
            addFiles(Array.from(event.target.files ?? []));
            event.target.value = '';
          }}
          className="sr-only"
        />
        <label
          htmlFor={inputId}
          aria-disabled={full || loading || busy !== null}
          className={inkButton({
            tone: 'outline',
            size: 'card',
            className: cn('cursor-pointer', (full || loading || busy !== null) && 'pointer-events-none opacity-50'),
          })}
        >
          <ImagePlus size={18} aria-hidden="true" />
          {full ? 'Five pictures: delete one to add another' : 'Add pictures'}
        </label>
      </div>
    </section>
  );
}

function UploadBar({ fraction, name }: { fraction: number; name: string }) {
  const percent = Math.round(fraction * 100);
  return (
    <div className="flex flex-col gap-1">
      <div
        role="progressbar"
        aria-label={`Uploading ${name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full rounded-full bg-brand" style={{ width: `${percent}%` }} />
      </div>
      <span className="text-[12px] text-ink-muted">{percent}%</span>
    </div>
  );
}
