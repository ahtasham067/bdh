'use client';

import { useEffect, useRef } from 'react';
import { searchEventParams, trackPixel } from '@/lib/client/meta-pixel';

/**
 * Sends Meta's Search for `term` once it has rested a second: the product filters search with every
 * keystroke, and only what the customer stopped at is a search. The same term isn't sent twice in a row.
 */
export function useSearchEvent(term: string, category?: string | null): void {
  const sent = useRef('');

  useEffect(() => {
    const search = term.trim();
    if (!search || search === sent.current) return;
    const timer = window.setTimeout(() => {
      sent.current = search;
      trackPixel('Search', searchEventParams(search, category));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [term, category]);
}
