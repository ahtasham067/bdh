'use client';

import Link from 'next/link';
import { inkButton } from '@/components/ink/button';
import { CloseIcon } from '@/components/ink/icons';
import { CLEAR_FILTERS_HREF } from '@/lib/listing-query';
import { cn } from '@/lib/utils';

/** A filter a product list runs, shown as a chip that removes it: a link elsewhere, or a change here. */
export interface ActiveFilter {
  key: string;
  /** "Category", "Brand", "Search". */
  label: string;
  value: string;
  /** Where the list goes without it, or what removes it in place. */
  remove: { href: string } | { onRemove: () => void };
}

// The chosen pill's navy, with its ✕: a 44px target that never runs wider than the screen.
const chip = cn(
  inkButton({ tone: 'control', size: 'pill' }),
  'max-w-full gap-1.5 border-transparent bg-brand pr-3 font-extrabold text-on-brand hover:bg-brand-hover hover:text-on-brand',
);

/**
 * The filters a product list runs (its category, brand and search), each a chip whose ✕ removes it,
 * and "Clear filters" back to every product. Nothing without a filter.
 */
export function ActiveFilters({ filters, className }: { filters: ActiveFilter[]; className?: string }) {
  if (filters.length === 0) return null;
  return (
    <div role="group" aria-label="Active filters" className={cn('flex flex-wrap items-center gap-2', className)}>
      {filters.map((filter) => {
        // The name holds the chip's visible text ("Category: Pens"), for voice control.
        const removeLabel = `Remove filter ${filter.label}: ${filter.value}`;
        const content = (
          <>
            <span className="shrink-0 font-semibold opacity-80">{filter.label}:</span>
            <span className="min-w-0 truncate">{filter.value}</span>
            <CloseIcon size={16} className="shrink-0" />
          </>
        );
        return 'href' in filter.remove ? (
          <Link key={filter.key} href={filter.remove.href} scroll={false} aria-label={removeLabel} title={filter.value} className={chip}>
            {content}
          </Link>
        ) : (
          <button key={filter.key} type="button" onClick={filter.remove.onRemove} aria-label={removeLabel} title={filter.value} className={chip}>
            {content}
          </button>
        );
      })}
      <ClearFiltersLink />
    </div>
  );
}

/** "Clear filters": every product, no category, brand or search (also the empty list's way out). */
export function ClearFiltersLink({ className }: { className?: string }) {
  return (
    <Link href={CLEAR_FILTERS_HREF} className={inkButton({ tone: 'outline', size: 'pill', className: cn('font-extrabold', className) })}>
      Clear filters
    </Link>
  );
}
