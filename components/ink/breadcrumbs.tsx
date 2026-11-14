import Link from 'next/link';
import { cn } from '@/lib/utils';

export interface Crumb {
  name: string;
  /** Omitted for the current page. */
  href?: string;
}

/** Home › Category › Product: where the page sits, each step a link (the last one is the page itself). */
export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={cn('text-[15px]', className)}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-muted">
        {items.map((item, index) => (
          <li key={`${item.name}-${index}`} className="flex min-w-0 items-center gap-2">
            {index > 0 && <span aria-hidden="true">›</span>}
            {item.href ? (
              <Link
                href={item.href}
                // The vertical padding (cancelled by the negative margin) gives the link a 44px tap target.
                className="-my-[13px] py-[13px] font-bold text-ink underline decoration-1 underline-offset-[3px] hover:text-brand-strong"
              >
                {item.name}
              </Link>
            ) : (
              <span aria-current="page" className="truncate">
                {item.name}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
