'use client';

import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { productKind } from '@/components/ink/kinds';
import { cloudinarySrcSet, cloudinaryUrl, isPlaceholderImage } from '@/lib/images';
import { cn } from '@/lib/utils';

interface ProductImageProps {
  name: string;
  category?: string | null;
  image?: string | null;
  /** Grid position, so products whose kind can't be told from their name vary their tint. */
  index?: number;
  /** Size of the fallback illustration. */
  iconSize?: number;
  /** Alt text of the photo; empty (decorative) by default, since the product name is usually next to it. */
  alt?: string;
  /** Magnify the photo under a mouse pointer (the product page). Touch and pen are left alone. */
  zoom?: boolean;
  /** How wide the photo shows, for choosing its size (`sizes`); the full width by default. */
  sizes?: string;
  /** Load at once and first (the product page's photo, the first row of cards); lazily otherwise. */
  priority?: boolean;
  className?: string;
  /** Badges and other overlays, drawn over the image. */
  children?: ReactNode;
}

const ZOOM = 2;

/**
 * A product's image well (DESIGN.md §7 "Product card"): the tint of its kind with the kind's
 * illustration, covered by the product photo once it loads. A photo that fails leaves the
 * illustration showing.
 */
export function ProductImage({
  name,
  category,
  image,
  index = 0,
  iconSize = 76,
  alt = '',
  zoom = false,
  sizes = '100vw',
  priority = false,
  className,
  children,
}: ProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const photo = useRef<HTMLImageElement | null>(null);
  const kind = productKind(name, category, index);
  const Illustration = kind.icon;
  const showPhoto = !isPlaceholderImage(image) && failedSrc !== image;
  const zoomable = zoom && showPhoto;

  // The photo is scaled around the pointer; styles are set directly, so moving doesn't re-render.
  const zoomAt = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || !photo.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 100;
    const y = ((event.clientY - box.top) / box.height) * 100;
    photo.current.style.transformOrigin = `${x}% ${y}%`;
    photo.current.style.transform = `scale(${ZOOM})`;
  };
  const zoomOut = () => {
    if (photo.current) photo.current.style.transform = '';
  };

  return (
    <div
      className={cn('relative flex items-center justify-center overflow-hidden', kind.tint, zoomable && 'cursor-zoom-in', className)}
      {...(zoomable && { onPointerEnter: zoomAt, onPointerMove: zoomAt, onPointerLeave: zoomOut })}
    >
      <Illustration size={iconSize} strokeWidth={iconSize >= 60 ? 1.2 : 1.4} className={kind.ink} />
      {showPhoto && (
        // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary URLs; images are unoptimized site-wide
        <img
          src={cloudinaryUrl(image!, zoomable ? 1280 : 960)}
          srcSet={cloudinarySrcSet(image!)}
          // Magnified twice under the mouse, the photo needs its largest size wherever a mouse is likely.
          sizes={zoomable ? '(min-width: 1024px) 1280px, 100vw' : sizes}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding="async"
          className={cn(
            'absolute inset-0 size-full object-cover',
            zoomable && 'transition-transform duration-200 ease-out will-change-transform motion-reduce:transition-none',
          )}
          onError={() => setFailedSrc(image!)}
          ref={(element) => {
            photo.current = element;
            if (element?.complete && element.naturalWidth === 0) setFailedSrc(image!);
          }}
        />
      )}
      {children}
    </div>
  );
}
