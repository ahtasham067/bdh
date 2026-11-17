'use client';

import { useState, type ReactNode } from 'react';
import { inkButton } from '@/components/ink/button';
import { cn } from '@/lib/utils';

export interface Chip {
  key: string | number;
  node: ReactNode;
  /** The chosen chip: always shown, even past the limit. */
  active?: boolean;
}

/** How many chips show before "+N more" (a shop with dozens of categories or brands). */
export const CHIP_LIMIT = 12;

/**
 * A row of filter pills (categories, brands): one scrolling row on narrow screens, wrapping from 1024.
 * Past `limit` chips the rest wait behind a "+N more" button, so a long list never pushes the page
 * down; the chosen one always shows. Hidden chips stay in the HTML (they are links crawlers follow).
 */
export function ChipRow({
  chips,
  label,
  labelledBy,
  as: Tag = 'div',
  limit = CHIP_LIMIT,
  className,
}: {
  chips: Chip[];
  /** The row's accessible name, unless `labelledBy` names an element holding it. */
  label?: string;
  labelledBy?: string;
  /** `nav` for rows of links, `div` (role group) for rows of buttons. */
  as?: 'nav' | 'div';
  limit?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const extra = chips.length - limit;
  const collapsed = extra > 0 && !open;
  return (
    <Tag
      {...(Tag === 'div' && { role: 'group' })}
      aria-label={label}
      aria-labelledby={labelledBy}
      className={cn('scrollbar-hide -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0', className)}
    >
      {chips.map((chip, index) => (
        <span key={chip.key} className={cn('flex shrink-0', collapsed && index >= limit && !chip.active && 'hidden')}>
          {chip.node}
        </span>
      ))}
      {extra > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className={inkButton({ tone: 'control', size: 'pill', className: 'shrink-0 border-transparent font-extrabold text-brand-strong' })}
        >
          {open ? 'Show fewer' : `+${extra} more`}
        </button>
      )}
    </Tag>
  );
}
