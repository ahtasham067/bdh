import type { ReactNode } from 'react';
import { formatCurrency } from '@/lib/currency';
import { cn } from '@/lib/utils';

interface SizeOptionProps {
  name: string;
  /** A second line under the name ("1 piece" for "Buy as"); sizes have none. */
  code?: string;
  /** The effective price (what the cart charges). */
  price: number | string;
  /** The price before the discount, struck through when `hasDiscount`. */
  originalPrice?: number | string;
  hasDiscount?: boolean;
  inStock: boolean;
  selected: boolean;
  onSelect: () => void;
  /** Extra lines under the price (stock, "Default"). */
  children?: ReactNode;
}

/**
 * A size to pick (DESIGN.md §7 "Size picker"): a card-like button with `aria-pressed`; the pressed
 * one is emerald. Out-of-stock sizes are disabled.
 */
export function SizeOption({ name, code, price, originalPrice, hasDiscount, inStock, selected, onSelect, children }: SizeOptionProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={!inStock}
      onClick={onSelect}
      className="group flex min-h-11 flex-col items-start gap-1 rounded-[8px] border-[1.5px] pastel:rounded-[18px] pastel:px-4 border-line-strong bg-surface px-3.5 py-3 text-left text-ink transition-colors outline-brand-strong hover:bg-paper-hover focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-on-brand aria-pressed:hover:bg-brand-hover"
    >
      <span className="text-[16px] font-bold">{name}</span>
      {(code || !inStock) && (
        <span className="text-[14px] text-ink-muted group-aria-pressed:text-on-brand-muted">
          {inStock ? code : code ? `${code} · Out of stock` : 'Out of stock'}
        </span>
      )}
      <span className="flex flex-wrap items-baseline gap-x-1.5 pt-1">
        <span className={cn('font-display text-[17px] font-bold', hasDiscount && 'text-brand-strong group-aria-pressed:text-on-brand')}>
          {formatCurrency(Number(price))}
        </span>
        {hasDiscount && originalPrice != null && (
          <s className="text-[14px] text-ink-muted group-aria-pressed:text-on-brand-muted">{formatCurrency(Number(originalPrice))}</s>
        )}
      </span>
      {children && <span className="flex flex-col gap-0.5 text-[14px] text-ink-muted group-aria-pressed:text-on-brand-muted">{children}</span>}
    </button>
  );
}
