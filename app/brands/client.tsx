'use client';

import Link from 'next/link';
import { ArrowRightIcon } from '@/components/ink/icons';
import { PageHead } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import { BRAND } from '@/lib/brand';
import { brandPath, type BrandSummary } from '@/lib/brands';
import { cn } from '@/lib/utils';

// /brands: every brand with products on sale, as pastel tiles; each opens the brand's page, where
// its products are listed by category.

// The tiles take the home page's fills in turn: pink, butter, mint, lilac.
const FILLS = ['bg-pastel-pink-soft', 'bg-pastel-butter-soft', 'bg-pastel-mint-soft', 'bg-pastel-lilac-soft'];

export default function BrandsClient({ brands, categories }: { brands: BrandSummary[] | null; categories?: string[] }) {
  const listed = (brands ?? []).filter((brand) => brand.productCount > 0);
  return (
    <StoreShell categories={categories}>
      <PageHead
        title="Shop by brand"
        lead={`The brands ${BRAND.name} sells. Open one to see its products by category.`}
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Brands' }]}
      />
      <section aria-label="Brands" className="ink-container pb-20 pt-10 lg:pt-12">
        {brands === null ? (
          <p className="py-12 text-center text-[17px] text-ink-muted">The brands couldn&apos;t be loaded. Please refresh the page.</p>
        ) : listed.length === 0 ? (
          <p className="py-12 text-center text-[17px] text-ink-muted">No brands yet. Browse all our products instead.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 lg:gap-4">
            {listed.map((brand, index) => (
              <li key={brand.id}>
                <Link
                  href={brandPath(brand.slug)}
                  className={cn(
                    'group flex h-full min-h-[120px] flex-col gap-2 rounded-[26px] p-5 text-ink no-underline shadow-(--shadow-card) outline-brand-strong transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none',
                    FILLS[index % FILLS.length],
                  )}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="font-display text-[20px] font-black leading-tight">{brand.name}</span>
                    <span aria-hidden="true" className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-surface/70">
                      <ArrowRightIcon size={16} />
                    </span>
                  </span>
                  <span className="text-[14px] font-bold text-ink-muted">
                    {brand.productCount} product{brand.productCount === 1 ? '' : 's'}
                  </span>
                  {brand.description && <span className="line-clamp-2 text-[14px] leading-[1.5] text-ink-soft">{brand.description}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </StoreShell>
  );
}
