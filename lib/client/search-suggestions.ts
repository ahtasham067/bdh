// The header search's suggestions (`components/search-autocomplete.tsx`): products and brands for
// what has been typed, from `/api/products/search`. Each search is cancelled when the next one
// starts (or the box goes away), so an earlier, slower answer never replaces a newer one, and a
// cancelled search is not an error.

import type { ProductJson } from '@/lib/client/purchase';

export interface SearchSuggestion extends ProductJson {
  category?: string;
  priceRange?: string | null;
}

/** A brand whose name holds the search, with (up to four of) the categories that hold its products. */
export interface BrandSuggestion {
  name: string;
  slug: string;
  productCount: number;
  categories: string[];
}

export interface Suggestions {
  products: SearchSuggestion[];
  brands: BrandSuggestion[];
}

export const NO_SUGGESTIONS: Suggestions = { products: [], brands: [] };

/** How many products the box lists. */
export const SUGGESTION_LIMIT = 8;

/** `/api/products/search` for `query`, kept to the scope (`searchScopeQuery`: '' or `&category=…`). */
export function suggestionsUrl(query: string, scopeQuery: string): string {
  return `/api/products/search?q=${encodeURIComponent(query)}&limit=${SUGGESTION_LIMIT}${scopeQuery}`;
}

/** The suggestions in an answer of `/api/products/search` (none for an unexpected one). */
export function readSuggestions(data: unknown): Suggestions {
  if (!data || typeof data !== 'object') return NO_SUGGESTIONS;
  const { success, products, brands } = data as { success?: unknown; products?: unknown; brands?: unknown };
  if (!success || !Array.isArray(products)) return NO_SUGGESTIONS;
  return {
    products: products as SearchSuggestion[],
    brands: Array.isArray(brands) ? (brands as BrandSuggestion[]) : [],
  };
}

/**
 * The suggestions for `query`, or null when `signal` cancelled the search (a newer one replaced it,
 * or the box went away): the caller then leaves everything as it is. Other failures throw.
 */
export async function fetchSuggestions(query: string, scopeQuery: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<Suggestions | null> {
  try {
    const response = await fetcher(suggestionsUrl(query, scopeQuery), { signal });
    const data: unknown = await response.json();
    return signal.aborted ? null : readSuggestions(data);
  } catch (error) {
    if (signal.aborted) return null;
    throw error;
  }
}
