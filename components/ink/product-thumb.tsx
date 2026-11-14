'use client';

import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { cloudinaryUrl, isPlaceholderImage } from '@/lib/images';
import { cn } from '@/lib/utils';

/**
 * A product's photo as a 48px square for admin lists (DESIGN.md §7 "Admin"). Without an uploaded
 * image it says "No image"; a photo that fails to load says "Can't load", never a broken image.
 */
export function ProductThumb({ image, className }: { image?: string | null; className?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const missing = isPlaceholderImage(image);

  if (missing || failedSrc === image) {
    return (
      <span
        className={cn(
          'flex size-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[8px] border border-dashed border-line-strong bg-paper text-center text-[12px] font-bold leading-[1.1] text-ink-muted',
          className,
        )}
      >
        <ImageOff size={14} aria-hidden="true" />
        {missing ? 'No image' : "Can't load"}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary URLs; images are unoptimized site-wide
    <img
      src={cloudinaryUrl(image!, 96)}
      alt=""
      width={48}
      height={48}
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(image!)}
      className={cn('size-12 shrink-0 rounded-[8px] border border-line bg-tint-stone object-cover', className)}
    />
  );
}
