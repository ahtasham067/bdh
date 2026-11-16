import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRightIcon } from '@/components/ink/icons';
import { cn } from '@/lib/utils';

/** The tiles' fills, in turn: pink, butter, mint, lilac, blue, soft pink; deep at night (app/theme-pastel.css). */
export const TILE_FILLS = [
  'bg-pastel-pink',
  'bg-pastel-butter dark:bg-pastel-butter-soft',
  'bg-pastel-mint-soft',
  'bg-pastel-lilac-soft',
  'bg-pastel-sky-soft',
  'bg-pastel-pink-soft',
];

export const tileFill = (index: number) => TILE_FILLS[index % TILE_FILLS.length];

/**
 * A pastel tile (DESIGN.md §7 "Home hero"): a white square holding an icon or a logo, an arrow and the
 * name on a fill. The categories' and the brands' tiles on the home page and on /categories and
 * /brands. A long name wraps anywhere (a single long word too) and stops at two lines, so a tile
 * never grows wider than its column.
 */
export function PastelTile({
  href,
  index,
  media,
  name,
  meta,
}: {
  href: string;
  /** Its place in the list: picks the fill. */
  index: number;
  /** The icon or the logo in the white square. */
  media: ReactNode;
  name: string;
  /** A line under the name, e.g. "12 products". */
  meta?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'relative flex h-full min-h-[112px] min-w-0 flex-col justify-between gap-3 rounded-[20px] p-3 text-ink no-underline shadow-(--shadow-card) outline-brand-strong transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none sm:p-4 lg:min-h-[150px] lg:rounded-[26px] lg:p-[18px]',
        tileFill(index),
      )}
    >
      <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-surface lg:size-[52px] lg:rounded-[18px]">
        {media}
      </span>
      <span
        aria-hidden="true"
        className="absolute right-3 top-3 hidden size-[30px] items-center justify-center rounded-full bg-surface/70 sm:flex lg:right-4 lg:top-[18px]"
      >
        <ArrowRightIcon size={16} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="line-clamp-2 hyphens-auto break-words text-[14px] font-extrabold leading-tight [overflow-wrap:anywhere] lg:text-[17px] lg:font-black">
          {name}
        </span>
        {meta && <span className="truncate text-[12px] font-bold text-ink-soft lg:text-[13px]">{meta}</span>}
      </span>
    </Link>
  );
}

/** The tiles' grid: 3 across on phones, 6 from 768. */
export const tileGrid = 'grid grid-cols-3 gap-2.5 md:grid-cols-6 lg:gap-3.5';
