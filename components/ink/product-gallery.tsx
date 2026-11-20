'use client';

import { useCallback, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react';
import { ProductImage } from '@/components/ink/product-image';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cloudinaryUrl } from '@/lib/images';
import { galleryUrls } from '@/lib/product-images';
import { cn } from '@/lib/utils';

// The product page's pictures (lib/product-images.ts), cover first, then in upload order. One track
// at every width, so each picture is fetched once: below 1024 it is swiped (scroll snap) with a
// "2 / 5" counter; from 1024 the thumbnails below it choose the picture, and the mouse magnifies it
// (ProductImage's zoom). A tap or click opens the picture large, to zoom further. The cover loads
// first; the others lazily. One picture is the page as it was; none is the kind's placeholder.

interface ProductGalleryProps {
  name: string;
  category?: string | null;
  image?: string | null;
  images?: readonly { id: number; url: string; isCover: boolean }[] | null;
}

const WELL = 'aspect-square rounded-[20px] bg-surface sm:rounded-[24px]';

const smooth = () => (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

export function ProductGallery({ name, category, image, images }: ProductGalleryProps) {
  const urls = galleryUrls({ image, images });
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [zoomed, setZoomed] = useState<number | null>(null);
  const count = urls.length;
  const label = (index: number) => (count > 1 ? `${name}, image ${index + 1} of ${count}` : name);

  // The picture a thumbnail or a key is scrolling to: the pictures passed on the way don't count.
  const target = useRef<number | null>(null);

  const goTo = useCallback(
    (index: number) => {
      const element = track.current;
      if (!element || count === 0) return;
      const next = Math.max(0, Math.min(count - 1, index));
      target.current = next;
      element.scrollTo({ left: next * element.clientWidth, behavior: smooth() });
      setActive(next);
    },
    [count],
  );

  // The picture in view, as the track is swiped.
  const onScroll = () => {
    const element = track.current;
    if (!element || element.clientWidth === 0) return;
    const position = element.scrollLeft / element.clientWidth;
    if (target.current !== null) {
      if (Math.abs(position - target.current) < 0.02) target.current = null;
      return;
    }
    const index = Math.max(0, Math.min(count - 1, Math.round(position)));
    if (index !== active) setActive(index);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (count < 2) return;
    if (event.key === 'ArrowRight') goTo(active + 1);
    else if (event.key === 'ArrowLeft') goTo(active - 1);
    else if (event.key === 'Home') goTo(0);
    else if (event.key === 'End') goTo(count - 1);
    else return;
    event.preventDefault();
  };

  if (count === 0) {
    return <ProductImage name={name} category={category} image={image} alt={name} iconSize={140} priority className={WELL} />;
  }

  return (
    // The arrow keys work from a picture and from a thumbnail alike.
    <div className="flex flex-col gap-3" onKeyDown={onKeyDown}>
      <div role="region" aria-roledescription="carousel" aria-label={`Pictures of ${name}`} className="relative" data-testid="product-gallery">
        <div
          ref={track}
          onScroll={onScroll}
          // A swipe or the wheel takes over from a scroll still on its way.
          onPointerDown={() => (target.current = null)}
          onWheel={() => (target.current = null)}
          className={cn('scrollbar-hide flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain', WELL)}
        >
          {urls.map((url, index) => (
            <div
              key={url}
              role={count > 1 ? 'group' : undefined}
              aria-roledescription={count > 1 ? 'slide' : undefined}
              aria-label={count > 1 ? `${index + 1} of ${count}` : undefined}
              className="relative w-full shrink-0 snap-center"
            >
              {/* The picture opens it large; the mouse still magnifies it in place (ProductImage's zoom). */}
              <button
                type="button"
                onClick={() => setZoomed(index)}
                tabIndex={index === active ? 0 : -1}
                className="block size-full cursor-zoom-in rounded-[inherit] outline-brand-strong focus-visible:outline-2 focus-visible:-outline-offset-4"
              >
                <span className="sr-only">Zoom: </span>
                <ProductImage name={name} category={category} image={url} alt={label(index)} iconSize={140} zoom priority={index === 0} className="size-full" />
              </button>
            </div>
          ))}
        </div>

        {count > 1 && (
          <p
            aria-live="polite"
            className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-ink/75 px-3 py-1 text-[14px] font-bold text-on-brand tabular-nums lg:hidden"
          >
            <span className="sr-only">Image </span>
            {active + 1} / {count}
          </p>
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-3 left-3 flex size-9 items-center justify-center rounded-full bg-surface/90 text-ink-soft lg:hidden"
        >
          <ZoomIn size={18} />
        </span>
      </div>

      {count > 1 && (
        <ul className="hidden gap-2.5 lg:flex" aria-label="Choose a picture">
          {urls.map((url, index) => (
            <li key={url} className="w-[calc((100%-4*0.625rem)/5)]">
              <button
                type="button"
                onClick={() => goTo(index)}
                aria-current={index === active ? 'true' : undefined}
                className={cn(
                  'block aspect-square w-full overflow-hidden rounded-[12px] border-2 bg-surface outline-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2',
                  index === active ? 'border-brand' : 'border-transparent hover:border-line-strong',
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary URLs; images are unoptimized site-wide */}
                <img src={cloudinaryUrl(url, 160)} alt="" loading="lazy" decoding="async" width={160} height={160} className="size-full object-cover" />
                <span className="sr-only">
                  Show image {index + 1} of {count}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <ZoomDialog name={name} urls={urls} index={zoomed} onIndex={setZoomed} />
    </div>
  );
}

/** A picture large, on the whole screen, with the others a button away. */
function ZoomDialog({ name, urls, index, onIndex }: { name: string; urls: string[]; index: number | null; onIndex: (index: number | null) => void }) {
  const count = urls.length;
  if (index === null) return null;
  const alt = count > 1 ? `${name}, image ${index + 1} of ${count}` : name;
  return (
    <Dialog open onOpenChange={(open) => !open && onIndex(null)}>
      <DialogContent className="flex h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] flex-col gap-3 p-3 sm:max-w-[min(90vw,900px)] sm:p-4">
        <DialogTitle className="pr-12 text-[16px]">{alt}</DialogTitle>
        <DialogDescription className="sr-only">Tap the picture to zoom in or out. Pinch to zoom further.</DialogDescription>
        {/* A new picture starts unmagnified. */}
        <ZoomPicture key={urls[index]} url={urls[index]} alt={alt} />
        {count > 1 && (
          <div className="flex items-center justify-between gap-3">
            <button type="button" onClick={() => onIndex((index - 1 + count) % count)} className={ROUND}>
              <ChevronLeft size={20} aria-hidden="true" />
              <span className="sr-only">Previous image</span>
            </button>
            <p className="text-[15px] font-bold text-ink tabular-nums" aria-live="polite">
              {index + 1} / {count}
            </p>
            <button type="button" onClick={() => onIndex((index + 1) % count)} className={ROUND}>
              <ChevronRight size={20} aria-hidden="true" />
              <span className="sr-only">Next image</span>
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const ROUND =
  'flex size-11 items-center justify-center rounded-full border-[1.5px] border-line-strong bg-surface text-ink outline-brand-strong hover:bg-paper-hover focus-visible:outline-2';

/** A tap magnifies the picture around the tapped spot (then drag to look around); another shrinks it. */
function ZoomPicture({ url, alt }: { url: string; alt: string }) {
  const [magnified, setMagnified] = useState(false);
  const frame = useRef<HTMLDivElement>(null);

  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    setMagnified((on) => !on);
    // Keep the tapped spot under the finger.
    requestAnimationFrame(() => {
      const element = frame.current;
      if (!element) return;
      element.scrollLeft = x * element.scrollWidth - element.clientWidth / 2;
      element.scrollTop = y * element.scrollHeight - element.clientHeight / 2;
    });
  };

  return (
    <div ref={frame} className="relative min-h-0 grow overflow-auto rounded-[12px] bg-surface">
      <button
        type="button"
        onClick={toggle}
        aria-pressed={magnified}
        className={cn('block outline-brand-strong focus-visible:outline-2', magnified ? 'w-[250%] cursor-zoom-out' : 'size-full cursor-zoom-in')}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary URLs; images are unoptimized site-wide */}
        <img src={cloudinaryUrl(url, 1280)} alt={alt} className={cn('mx-auto', magnified ? 'w-full' : 'size-full object-contain')} />
        <span className="sr-only">Zoom</span>
      </button>
    </div>
  );
}
