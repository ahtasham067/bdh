'use client';

import { LayoutGrid, List } from 'lucide-react';
import type { ProductView } from '@/lib/product-view';
import { cn } from '@/lib/utils';

const VIEWS: { value: ProductView; label: string; icon: typeof List }[] = [
  { value: 'grid', label: 'Card view', icon: LayoutGrid },
  { value: 'list', label: 'List view', icon: List },
];

/** Cards or list: a two-button segmented control above a product list (the words hide on phones). */
export function ViewToggle({ view, onChange, className }: { view: ProductView; onChange: (view: ProductView) => void; className?: string }) {
  return (
    // On the pastel skin: a white pill holding two pill buttons, the chosen one navy.
    <div
      role="group"
      aria-label="Show products as"
      className={cn('flex shrink-0 overflow-hidden rounded-[8px] border-[1.5px] border-line-strong pastel:gap-1 pastel:rounded-full pastel:border-line pastel:bg-surface pastel:p-[3px]', className)}
    >
      {VIEWS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          title={label}
          onClick={() => onChange(value)}
          className="flex h-11 items-center justify-center gap-1.5 bg-surface px-3 text-[14px] font-semibold text-ink-soft transition-colors outline-brand-strong hover:bg-paper-hover focus-visible:outline-2 focus-visible:-outline-offset-2 aria-pressed:bg-tint-brand aria-pressed:text-ink max-sm:w-11 max-sm:px-0 [&+button]:border-l-[1.5px] [&+button]:border-line-strong pastel:h-10 pastel:rounded-full pastel:px-3.5 pastel:font-extrabold pastel:aria-pressed:bg-brand pastel:aria-pressed:text-on-brand pastel:max-sm:w-10 pastel:max-sm:px-0 pastel:[&+button]:border-l-0"
        >
          <Icon size={18} strokeWidth={2} aria-hidden="true" />
          <span className="max-sm:sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
