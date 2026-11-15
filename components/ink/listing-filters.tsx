'use client';

import { useState, type FormEvent } from 'react';
import { inkButton } from '@/components/ink/button';
import { NativeSelect } from '@/components/ink/form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LISTING_SORTS, parsePriceBound, type ListingSort, type PriceRange } from '@/lib/listing-filters';
import { cn } from '@/lib/utils';

/**
 * The product list's sort and price range (lib/listing-filters.ts), on the product list, a category's
 * page and a brand's page. The sort applies as soon as it is picked; the price range when the customer
 * presses Apply (or Enter), so typing doesn't reload the list on every key.
 */
export function ListingFilters({
  sort,
  price,
  onSortChange,
  onPriceChange,
  className,
}: {
  sort: ListingSort;
  price: PriceRange;
  onSortChange: (sort: ListingSort) => void;
  onPriceChange: (price: PriceRange) => void;
  className?: string;
}) {
  const [min, setMin] = useState(price.min === null ? '' : String(price.min));
  const [max, setMax] = useState(price.max === null ? '' : String(price.max));
  const [problem, setProblem] = useState('');

  // The fields follow the applied range (cleared, or set from the address).
  const applied = `${price.min ?? ''}-${price.max ?? ''}`;
  const [shown, setShown] = useState(applied);
  if (shown !== applied) {
    setShown(applied);
    setMin(price.min === null ? '' : String(price.min));
    setMax(price.max === null ? '' : String(price.max));
  }

  const apply = (event: FormEvent) => {
    event.preventDefault();
    const low = min.trim() === '' ? null : parsePriceBound(min);
    const high = max.trim() === '' ? null : parsePriceBound(max);
    if ((min.trim() !== '' && low === null) || (max.trim() !== '' && high === null)) {
      setProblem('Enter prices in rupees, like 50 or 120.50.');
      return;
    }
    setProblem('');
    onPriceChange(low !== null && high !== null && low > high ? { min: high, max: low } : { min: low, max: high });
  };

  const priced = price.min !== null || price.max !== null;
  const priceInput = 'h-11 w-full min-w-0 pastel:rounded-full pastel:px-4';

  return (
    <div className={cn('flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-4', className)}>
      <div className="flex flex-col gap-2 sm:w-[220px]">
        <Label htmlFor="listing-sort">Sort by</Label>
        <NativeSelect
          id="listing-sort"
          value={sort}
          onChange={(event) => onSortChange(event.target.value as ListingSort)}
          className="pastel:rounded-full pastel:pl-4"
        >
          {LISTING_SORTS.map((entry) => (
            <option key={entry.value} value={entry.value}>
              {entry.label}
            </option>
          ))}
        </NativeSelect>
      </div>

      <form onSubmit={apply} noValidate aria-label="Price range" className="flex flex-col gap-2">
        <span id="listing-price" className="text-[15px] font-bold leading-none text-ink">
          Price (₨)
        </span>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-labelledby="listing-price">
          <Input
            aria-label="Lowest price"
            inputMode="decimal"
            placeholder="Min"
            value={min}
            onChange={(event) => setMin(event.target.value)}
            className={cn(priceInput, 'max-w-[110px]')}
          />
          <span aria-hidden="true" className="text-ink-muted">
            to
          </span>
          <Input
            aria-label="Highest price"
            inputMode="decimal"
            placeholder="Max"
            value={max}
            onChange={(event) => setMax(event.target.value)}
            className={cn(priceInput, 'max-w-[110px]')}
          />
          <button type="submit" className={inkButton({ tone: 'outline', size: 'card', className: 'px-4 pastel:rounded-full' })}>
            Apply
          </button>
          {priced && (
            <button
              type="button"
              onClick={() => {
                setProblem('');
                onPriceChange({ min: null, max: null });
              }}
              className={inkButton({ tone: 'control', size: 'card', className: 'px-4 pastel:rounded-full' })}
            >
              Clear price
            </button>
          )}
        </div>
        {problem && (
          <p role="alert" className="text-[14px] font-semibold text-sale">
            {problem}
          </p>
        )}
      </form>
    </div>
  );
}
