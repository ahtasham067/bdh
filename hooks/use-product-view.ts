'use client';

import { useSyncExternalStore } from 'react';
import { productViewCookie, type ProductView } from '@/lib/product-view';

// The chosen view, shared by every product list on the page and saved in a cookie for the next one.
let chosen: ProductView | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** `[view, setView]`: `initial` is what the server read from the cookie. */
export function useProductView(initial: ProductView): [ProductView, (view: ProductView) => void] {
  const view = useSyncExternalStore(
    subscribe,
    () => chosen ?? initial,
    () => initial,
  );
  const setView = (next: ProductView) => {
    chosen = next;
    document.cookie = productViewCookie(next);
    for (const listener of listeners) listener();
  };
  return [view, setView];
}
