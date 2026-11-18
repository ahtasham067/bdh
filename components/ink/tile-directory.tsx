'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { SearchIcon } from '@/components/ink/icons';
import { PastelTile } from '@/components/ink/pastel-tile';

export interface DirectoryItem {
  key: string | number;
  href: string;
  name: string;
  meta?: string;
  media: ReactNode;
}

/** Past this many, the list gets a filter field (a shop with dozens of categories or brands). */
const FILTER_FROM = 12;

/**
 * Every category or brand as pastel tiles (/categories, /brands): 2 across on small phones, then 3,
 * 4 and 6. With more than 12, a field above them narrows the list by name. Every tile is in the HTML,
 * so crawlers find them all.
 */
export function TileDirectory({
  items,
  noun,
  emptyText,
  emptyLink,
}: {
  items: DirectoryItem[];
  noun: string;
  emptyText: string;
  /** Where to go instead when there is nothing to list. */
  emptyLink?: { href: string; label: string };
}) {
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLocaleLowerCase();
  const shown = wanted ? items.filter((item) => item.name.toLocaleLowerCase().includes(wanted)) : items;
  return (
    <div className="flex flex-col gap-5">
      {items.length > FILTER_FROM && (
        <div className="relative w-full sm:max-w-[420px]">
          <Input
            type="search"
            aria-label={`Find a ${noun}`}
            placeholder={`Find a ${noun}...`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-11 pastel:rounded-full pastel:pl-12"
          />
          <SearchIcon size={20} className="pointer-events-none absolute left-[14px] top-[13px] text-ink-muted pastel:left-[18px]" />
        </div>
      )}
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-4 py-12 text-center">
          <p className="text-[17px] text-ink-muted">{emptyText}</p>
          {emptyLink && (
            <Link href={emptyLink.href} className="text-[17px] font-bold text-ink underline decoration-1 underline-offset-[3px] hover:text-brand-strong">
              {emptyLink.label}
            </Link>
          )}
        </div>
      ) : shown.length === 0 ? (
        <p role="status" className="py-12 text-center text-[17px] text-ink-muted">
          No {noun} matches &ldquo;{query.trim()}&rdquo;.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-2.5 min-[480px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 lg:gap-3.5">
          {shown.map((item, index) => (
            <li key={item.key} className="min-w-0">
              <PastelTile href={item.href} index={index} name={item.name} meta={item.meta} media={item.media} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
