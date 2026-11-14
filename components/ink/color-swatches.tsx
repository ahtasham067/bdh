'use client';

import { cardSwatches, type ProductJson } from '@/lib/client/purchase';
import { cn } from '@/lib/utils';

/** Swatches in a card row: 3 on phones (the card is ~150px wide there), 4 from 640px. */
const PHONE_ROW = 3;
const WIDE_ROW = 4;

// A 44px target around a 26px circle; the row is pulled out by the 9px between them, so the first
// circle lines up with the text above it.
const target =
  'group grid size-11 shrink-0 place-items-center rounded-full outline-brand-strong focus-visible:outline-2 focus-visible:-outline-offset-4 disabled:pointer-events-none disabled:opacity-40';

interface ColorSwatchesProps {
  /** The product's name, for the group's label. */
  name: string;
  colors: NonNullable<ProductJson['colors']>;
  /** The color picked, or null before a pick. */
  value: string | null;
  onChange: (color: string) => void;
  /** Opens the quick-add dialog, which lists every color (the "+N" button). */
  onMore: () => void;
  disabled?: boolean;
}

/**
 * A product card's colors (DESIGN.md §7 "Product card"): "N colors" or "Color: Blue" over a row of
 * swatches to pick from, and "+N" for the colors the row has no room for.
 */
export function ColorSwatches({ name, colors, value, onChange, onMore, disabled = false }: ColorSwatchesProps) {
  const phone = cardSwatches(colors.length, PHONE_ROW);
  const wide = cardSwatches(colors.length, WIDE_ROW);
  const rendered = Math.max(phone.shown, wide.shown);

  const more = (count: number, className: string) => (
    <button
      type="button"
      onClick={onMore}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-label={`More colors of ${name}`}
      title={`${count} more ${count === 1 ? 'color' : 'colors'}`}
      className={cn(target, className)}
    >
      <span className="flex size-[26px] items-center justify-center rounded-full border-[1.5px] border-line-strong text-[12px] font-bold text-ink-soft transition-colors group-hover:border-brand group-hover:text-brand-strong">
        +{count}
      </span>
    </button>
  );

  return (
    <div className="flex flex-col">
      <span className="text-[12px] text-ink-muted" aria-live="polite">
        {value ? (
          <>
            Color: <span className="font-semibold text-ink">{value}</span>
          </>
        ) : (
          `${colors.length} colors`
        )}
      </span>
      <div role="group" aria-label={`Colors of ${name}`} className="-mx-[9px] flex">
        {colors.slice(0, rendered).map((color, index) => (
          <button
            key={color.name}
            type="button"
            aria-pressed={value === color.name}
            aria-label={color.name}
            title={color.name}
            disabled={disabled}
            onClick={() => onChange(color.name)}
            className={cn(target, index >= phone.shown && 'max-sm:hidden', index >= wide.shown && 'sm:hidden')}
          >
            <span
              aria-hidden="true"
              className="size-[26px] rounded-full border border-black/15 shadow-[inset_0_0_0_2px_rgba(255,255,255,0.6)] transition-transform group-hover:scale-110 group-aria-pressed:ring-2 group-aria-pressed:ring-brand-strong group-aria-pressed:ring-offset-2 group-aria-pressed:ring-offset-surface motion-reduce:transition-none dark:border-white/40"
              style={{ backgroundColor: color.hex }}
            />
          </button>
        ))}
        {phone.more > 0 && more(phone.more, 'sm:hidden')}
        {wide.more > 0 && more(wide.more, 'max-sm:hidden')}
      </div>
    </div>
  );
}
