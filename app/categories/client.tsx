'use client';

import { kindFor } from '@/components/ink/kinds';
import { PageHead } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import { TileDirectory } from '@/components/ink/tile-directory';
import { categoryPath } from '@/lib/categories';
import type { StoreCategory } from '@/lib/server/storefront';

// /categories: every category as the home page's pastel tiles (its "View all"), however many there are.

export default function CategoriesClient({ categories }: { categories: StoreCategory[] | null }) {
  const list = categories ?? [];
  return (
    <StoreShell categories={list.map((category) => category.name)}>
      <PageHead title="All categories" lead="Pick a category to see its products." breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Categories' }]} />
      <section aria-label="Categories" className="ink-container pb-20 pt-10 lg:pt-12">
        {categories === null ? (
          <p className="py-12 text-center text-[17px] text-ink-muted">The categories couldn&apos;t be loaded. Please refresh the page.</p>
        ) : (
          <TileDirectory
            noun="category"
            emptyText="No categories yet."
            emptyLink={{ href: '/products', label: 'Browse all products' }}
            items={list.map((category, index) => {
              const Icon = kindFor(category.name, index).icon;
              return {
                key: `${category.id}-${category.name}`,
                href: categoryPath(category.name),
                name: category.name,
                media: <Icon size={22} strokeWidth={1.8} className="lg:size-[26px]" />,
              };
            })}
          />
        )}
      </section>
    </StoreShell>
  );
}
