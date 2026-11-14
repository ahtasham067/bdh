import Link from 'next/link';
import { BRAND } from '@/lib/brand';
import { cn } from '@/lib/utils';

// The pastel skin's tile is butter with navy letters (pastelTile).
const pastelTile = 'pastel:rounded-[14px] pastel:bg-pastel-butter pastel:text-pastel-navy';

const TONES = {
  // On the emerald header and the deep emerald footer: a white tile with an emerald letter, white wordmark.
  brand: { tile: `bg-white text-brand-strong dark:text-on-highlight ${pastelTile}`, name: 'text-on-header', sub: 'text-on-header-muted' },
  deep: { tile: `bg-white text-brand-strong dark:text-on-highlight ${pastelTile}`, name: 'text-on-deep', sub: 'text-on-deep-muted' },
  // On a light surface (the admin): an emerald tile with a white letter; the wordmark at 18px fits the sidebar.
  // A narrower tile and a 17px wordmark there, so the name stays on one line in the 264px sidebar.
  light: { tile: 'bg-brand text-on-brand px-1.5 text-[15px]', name: 'text-ink text-[17px] whitespace-nowrap', sub: 'text-ink-muted' },
} as const;

/** The store's logo (DESIGN.md §7 "Logo"): the "BDH" tile and the wordmark (lib/brand.ts), linking home when `href` is set. */
export function StoreLogo({
  tone,
  href = '/',
  subtitle = BRAND.tagline,
  className,
  markClassName,
}: {
  tone: keyof typeof TONES;
  href?: string | null;
  subtitle?: string;
  className?: string;
  /** For the tile (e.g. hidden where the header has no room for it). */
  markClassName?: string;
}) {
  const colors = TONES[tone];
  const content = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'flex h-11 min-w-11 shrink-0 items-center justify-center rounded-[10px] px-2 font-display text-[18px] font-black tracking-[0.02em] max-md:h-10 max-md:min-w-10 max-md:px-1.5 max-md:text-[16px]',
          colors.tile,
          markClassName,
        )}
      >
        {BRAND.mark}
      </span>
      <span className="flex flex-col gap-1">
        <span className={cn('font-display text-[21px] font-bold leading-none max-md:text-[18px] max-sm:text-[17px]', colors.name)}>{BRAND.name}</span>
        <span className={cn('text-[13px] leading-none max-md:text-[12px]', colors.sub)}>{subtitle}</span>
      </span>
    </>
  );
  const frame = cn('flex shrink-0 items-center gap-3 no-underline', className);
  return href ? (
    <Link href={href} className={cn(frame, 'rounded-[8px] outline-current focus-visible:outline-2 focus-visible:outline-offset-2')}>
      {content}
    </Link>
  ) : (
    <span className={frame}>{content}</span>
  );
}
