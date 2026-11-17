import Link from 'next/link';
import { BrandMark, productCountLabel } from '@/components/ink/brand-mark';
import { PastelTile, tileGrid } from '@/components/ink/pastel-tile';
import { sectionTitle, sectionTitleLink } from '@/components/ink/section-styles';
import { brandPath, BRANDS_PATH, type BrandSummary } from '@/lib/brands';
import { cn } from '@/lib/utils';

/** As many brands as categories: two rows of 6 from 1024, 6 below (two rows of 3, one row of 6 from 768). */
const LIST_LIMIT = { narrow: 6, wide: 12 };

/**
 * "Shop by brand" on the home page (DESIGN.md §7), the categories' twin: the brands with the most
 * products on sale as pastel tiles (logo, else initial; name; count), "View all" to /brands when more
 * have products. Brands without products on sale, and switched-off ones (the API leaves those out for
 * customers already), are left out; with none, no section.
 */
export function BrandTiles({ brands }: { brands: BrandSummary[] | null }) {
  const listed = (brands ?? [])
    .filter((brand) => brand.productCount > 0 && brand.active !== false)
    .sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name));
  if (listed.length === 0) return null;
  const moreNarrow = listed.length > LIST_LIMIT.narrow;
  const moreWide = listed.length > LIST_LIMIT.wide;
  return (
    <section aria-labelledby="home-brands" className="ink-container mt-9 grid grid-cols-[1fr_auto] items-center gap-x-5 lg:mt-11">
      <h2 id="home-brands" className={cn(sectionTitle, 'min-w-0')}>
        Shop by brand
      </h2>
      <Link
        href={BRANDS_PATH}
        aria-label={`View all ${listed.length} brands`}
        className={cn(sectionTitleLink, 'text-[14px] lg:text-[15px]', !moreNarrow && 'max-lg:hidden', !moreWide && 'lg:hidden')}
      >
        View all
      </Link>
      <ul className={cn(tileGrid, 'col-span-full mt-3.5 lg:mt-[18px]')}>
        {listed.slice(0, LIST_LIMIT.wide).map((brand, index) => (
          <li key={brand.id} className={cn('min-w-0', index >= LIST_LIMIT.narrow && 'max-lg:hidden')}>
            <PastelTile
              href={brandPath(brand.slug)}
              index={index + 2}
              name={brand.name}
              meta={productCountLabel(brand.productCount)}
              media={<BrandMark name={brand.name} image={brand.image} />}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
