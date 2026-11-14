import Link from 'next/link';
import { cardFills, sectionTitle, sectionTitleLink } from '@/components/ink/section-styles';
import { ArrowRightIcon } from '@/components/ink/icons';
import { InkProductCard, type InkProduct } from '@/components/ink/product-card';
import { cn } from '@/lib/utils';

/**
 * "Featured products" (DESIGN.md §7 "Featured rail"): the products the admin features, on the page's
 * blue, up to eight in two rows of four from 1024px and a row that scrolls sideways on narrow screens,
 * each card on its own pastel. Hidden when nothing is featured.
 */
export function FeaturedRail({ products }: { products: InkProduct[] }) {
  if (products.length === 0) return null;
  return (
    <section aria-labelledby="featured-title" className="ink-container mt-9 lg:mt-11">
      <div className="mb-3.5 flex items-center justify-between gap-5 lg:mb-[18px]">
        <h2 id="featured-title" className={sectionTitle}>
          Featured products
        </h2>
        <Link href="/products" className={sectionTitleLink}>
          View all <ArrowRightIcon size={18} />
        </Link>
      </div>
      {/* The scrolling row keeps room below for the cards' shadows, and runs to the screen's edge. */}
      <div
        className={cn(
          'scrollbar-hide -mr-4 grid auto-cols-[170px] grid-flow-col gap-3 overflow-x-auto pb-3 pr-4 sm:auto-cols-[210px] lg:mr-0 lg:grid-flow-row lg:grid-cols-4 lg:gap-5 lg:overflow-visible lg:pb-0 lg:pr-0',
          cardFills,
        )}
      >
        {products.slice(0, 8).map((product, index) => (
          <InkProductCard key={product.id} {...product} index={index} />
        ))}
      </div>
    </section>
  );
}
