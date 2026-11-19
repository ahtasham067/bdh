import Link from 'next/link';
import { inkButton } from '@/components/ink/button';
import { sectionTitle } from '@/components/ink/section-styles';
import { BRAND_STRIP_MAX, brandStripPlan, overflowLabel, stripBrands, tierShowing, type BrandStripTier } from '@/lib/brand-strip';
import { brandPath, BRANDS_PATH, type BrandSummary } from '@/lib/brands';
import { cloudinaryUrl } from '@/lib/images';
import { cn } from '@/lib/utils';

// Literal class lists, so Tailwind sees them: a chip hidden below the width that first shows it, and
// each "+N more" chip shown only at its own widths (lib/brand-strip.ts has the counts).
const HIDDEN_BELOW: Record<BrandStripTier, string> = {
  phone: '',
  tablet: 'max-md:hidden',
  laptop: 'max-lg:hidden',
  desktop: 'max-xl:hidden',
};
const ONLY_AT: Record<BrandStripTier, string> = {
  phone: 'md:hidden',
  tablet: 'max-md:hidden lg:hidden',
  laptop: 'max-lg:hidden xl:hidden',
  desktop: 'max-xl:hidden',
};

// The category chips' look (the home page's "Shop our products"): a white 44px pill on the blue.
const chip = inkButton({ tone: 'control', size: 'pill', className: 'max-w-full border-transparent font-extrabold' });

/**
 * "Shop by brand" on the home page (DESIGN.md §7), right above "Shop by category": the brands with
 * products on sale as chips (logo and name), 4 on phones, 6 from 768, 8 from 1024 and 10 from 1280,
 * then "+N more" to /brands for the rest. Every width's chips come from the same HTML (CSS picks them),
 * so nothing moves once the page loads. No brand with products: no section at all.
 */
export function BrandStrip({ brands, className }: { brands: BrandSummary[] | null | undefined; className?: string }) {
  const listed = stripBrands(brands);
  if (listed.length === 0) return null;
  const overflow = brandStripPlan(listed.length).filter((tier) => tier.more > 0);
  return (
    <section aria-labelledby="home-brands" className={cn('flex flex-col pb-1.5 lg:pb-2', className)}>
      <h2 id="home-brands" className={sectionTitle}>
        Shop by brand
      </h2>
      <ul className="mt-3.5 flex flex-wrap gap-2 lg:mt-[18px]">
        {listed.slice(0, BRAND_STRIP_MAX).map((brand, index) => (
          <li key={brand.id} className={cn('flex min-w-0 max-w-full', HIDDEN_BELOW[tierShowing(index) ?? 'desktop'])}>
            <Link href={brandPath(brand.slug)} title={brand.name} className={cn(chip, brand.image && 'pl-2')}>
              {brand.image && (
                // eslint-disable-next-line @next/next/no-img-element -- Cloudinary sizes it (lib/images.ts)
                <img
                  src={cloudinaryUrl(brand.image, 56)}
                  alt=""
                  width={28}
                  height={28}
                  decoding="async"
                  className="size-7 shrink-0 rounded-full bg-surface object-contain"
                />
              )}
              <span className="truncate">{brand.name}</span>
            </Link>
          </li>
        ))}
        {overflow.map(({ tier, more }) => {
          const label = overflowLabel(more);
          return (
            <li key={tier} className={cn('flex', ONLY_AT[tier])}>
              <Link href={BRANDS_PATH} aria-label={label.ariaLabel} className={cn(chip, 'text-brand-strong')}>
                {label.text}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
