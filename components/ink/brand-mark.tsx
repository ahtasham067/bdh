import { cloudinaryUrl } from '@/lib/images';

/**
 * A brand's mark in a tile's white square: its logo (sized by Cloudinary, kept whole), else the first
 * letter of its name.
 */
export function BrandMark({ name, image }: { name: string; image?: string }) {
  if (image) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Cloudinary sizes it (lib/images.ts)
      <img src={cloudinaryUrl(image, 112)} alt="" width={52} height={52} loading="lazy" decoding="async" className="size-full object-contain p-1" />
    );
  }
  return (
    <span aria-hidden="true" className="font-display text-[20px] font-black leading-none text-ink lg:text-[24px]">
      {Array.from(name.trim())[0]?.toLocaleUpperCase() ?? '?'}
    </span>
  );
}

/** "1 product", "12 products". */
export function productCountLabel(count: number): string {
  return `${count} product${count === 1 ? '' : 's'}`;
}
