import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { categoryPath } from '@/lib/categories';

/**
 * Emerald & Mint category tile (DESIGN.md §7 "Category tile"): the category's name as a quiet text card,
 * linking to its products.
 */
export function CategoryTile({ name }: { name: string }) {
  return (
    <Link
      href={categoryPath(name)}
      className="group flex min-h-[60px] items-center justify-between gap-3 rounded-card border border-line bg-surface px-[18px] py-3.5 text-ink no-underline transition-colors hover:border-brand outline-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <span className="line-clamp-2 text-[16px] font-bold leading-[1.3]">{name}</span>
      <ArrowRight
        size={18}
        aria-hidden="true"
        className="shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink motion-reduce:transition-none"
      />
    </Link>
  );
}
