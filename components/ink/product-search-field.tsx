'use client';

import { Input } from '@/components/ui/input';
import { SearchIcon } from '@/components/ink/icons';
import { cn } from '@/lib/utils';

/**
 * The product grid's name filter (home and product list pages): the standard input with a search icon.
 * The product lists pass a shorter `placeholder`, which fits beside their phones' Filters button.
 */
export function ProductSearchField({
  value,
  onChange,
  placeholder = 'Search products by name...',
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative w-full', className)}>
      <Input
        type="search"
        aria-label="Filter products by name"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="pl-11 pastel:rounded-full pastel:pl-12"
      />
      <SearchIcon size={20} className="pointer-events-none absolute left-[14px] top-[13px] text-ink-muted pastel:left-[18px]" />
    </div>
  );
}
