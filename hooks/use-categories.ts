'use client';

import { useEffect, useState } from 'react';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';

export interface StoreCategory {
  id: number;
  name: string;
  description?: string;
  image?: string;
}

/** A category as a server page loads it (`liveCategories()` in lib/server/storefront.ts). */
export interface LoadedCategory {
  id: number;
  name: string;
  description?: string | null;
  image?: string | null;
}

const LOAD_CATEGORIES = { action: 'load the categories' };

const fromLoaded = (category: LoadedCategory): StoreCategory => ({
  id: category.id,
  name: category.name,
  ...(category.description != null && { description: category.description }),
  ...(category.image != null && { image: category.image }),
});

/**
 * The categories the admin manages, fetched on every visit so additions, renames and deletions
 * show at once. A storefront page passes the list its server loaded (`initial`), so the HTML already
 * links every category (for crawlers and a first paint without placeholders); without one (null when
 * the server couldn't load it) the browser fetches them. `retry` fetches them again after an error.
 */
export function useCategories(initial?: LoadedCategory[] | null) {
  const [categories, setCategories] = useState<StoreCategory[]>(() => (initial ? initial.map(fromLoaded) : []));
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(initial ? 'ready' : 'loading');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loadedByServer] = useState(Boolean(initial));

  useEffect(() => {
    // The server's list stands until a retry asks for a fresh one.
    if (loadedByServer && attempt === 0) return;
    let cancelled = false;
    setStatus('loading');
    setError('');
    (async () => {
      try {
        const response = await fetch('/api/categories');
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_CATEGORIES));
        const data: unknown = await response.json();
        if (cancelled) return;
        setCategories(Array.isArray(data) ? (data as StoreCategory[]) : []);
        setStatus('ready');
      } catch (failure) {
        if (cancelled) return;
        setCategories([]);
        setError(thrownErrorMessage(failure, LOAD_CATEGORIES));
        setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, loadedByServer]);

  return { categories, status, error, retry: () => setAttempt((count) => count + 1) };
}
