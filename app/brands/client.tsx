'use client';

import { BrandMark, productCountLabel } from '@/components/ink/brand-mark';
import { PageHead } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import { TileDirectory } from '@/components/ink/tile-directory';
import { BRAND } from '@/lib/brand';
import { brandPath, type BrandSummary } from '@/lib/brands';

// /brands: every brand with products on sale, as the home page's pastel tiles (its logo, else its
// initial; its count); each opens the brand's page, where its products are listed by category. Past
// 12 brands, a field narrows the list by name.

export default function BrandsClient({ brands, categories }: { brands: BrandSummary[] | null; categories?: string[] }) {
  const listed = (brands ?? []).filter((brand) => brand.productCount > 0 && brand.active !== false);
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
        ) : (
          <TileDirectory
            noun="brand"
            emptyText="No brands yet."
            emptyLink={{ href: '/products', label: 'Browse all products' }}
            items={listed.map((brand) => ({
              key: brand.id,
              href: brandPath(brand.slug),
              name: brand.name,
              meta: productCountLabel(brand.productCount),
              media: <BrandMark name={brand.name} image={brand.image} />,
            }))}
          />
        )}
      </section>
    </StoreShell>
  );
}
