'use client';

import { useState, useEffect, useRef } from 'react';
import { Input } from '@/components/ui/input';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ProductImage } from '@/components/ink/product-image';
import { listingPrice, listingUnitText, type ProductJson } from '@/lib/client/purchase';
import { formatCurrency } from '@/lib/currency';
import { brandCategoryPath, brandPath } from '@/lib/brands';
import { scopedSearchHref, searchScopeQuery, type SearchScope } from '@/lib/listing-query';

interface SearchSuggestion extends ProductJson {
  category?: string;
  priceRange?: string | null;
}

/** "₨20", "From ₨45", "₨170 / pack of 10" */
function priceLabel(suggestion: SearchSuggestion): string {
  const display = listingPrice(suggestion);
  return `${display.from ? 'From ' : ''}${formatCurrency(display.price)}${listingUnitText(display)}`;
}

/** A brand whose name holds the search, with (up to four of) the categories that hold its products. */
interface BrandSuggestion {
  name: string;
  slug: string;
  productCount: number;
  categories: string[];
}

interface SearchAutocompleteProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** Accessible name for the input, when no visible label names it. */
  ariaLabel?: string;
  /** Where the search runs (the header's "Search in"): the suggestions and "View all results" keep to it. */
  scope?: SearchScope;
}

export function SearchAutocomplete({
  searchTerm,
  onSearchChange,
  onSearchSubmit,
  placeholder = 'Search products...',
  className = '',
  ariaLabel,
  scope = null,
}: SearchAutocompleteProps) {
  const scopeQuery = searchScopeQuery(scope);
  const router = useRouter();
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [brandSuggestions, setBrandSuggestions] = useState<BrandSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  // Fetch suggestions from API
  const fetchSuggestions = async (query: string) => {
    if (query.length < 1) {
      setSuggestions([]);
      setBrandSuggestions([]);
      setIsOpen(false);
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch(`/api/products/search?q=${encodeURIComponent(query)}&limit=8${scopeQuery}`);
      const data = await response.json();

      if (data.success && data.products) {
        const brands: BrandSuggestion[] = Array.isArray(data.brands) ? data.brands : [];
        setSuggestions(data.products);
        setBrandSuggestions(brands);
        setIsOpen(data.products.length > 0 || brands.length > 0);
      } else {
        setSuggestions([]);
        setBrandSuggestions([]);
        setIsOpen(false);
      }
    } catch (error) {
      console.error('Search suggestions error:', error);
      setSuggestions([]);
      setBrandSuggestions([]);
      setIsOpen(false);
    } finally {
      setIsLoading(false);
    }
  };

  // Debounced search (again when the scope changes)
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      fetchSuggestions(searchTerm);
    }, 300);

    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm, scopeQuery]);

  // Handle input change
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    onSearchChange(value);
    setSelectedIndex(-1);
  };

  // Handle key navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Enter searches for what was typed, with or without suggestions showing.
    if (e.key === 'Enter') {
      e.preventDefault();
      const selectedSuggestion = isOpen ? suggestions[selectedIndex] : undefined;
      if (selectedSuggestion) {
        router.push(`/products/${selectedSuggestion.slug || selectedSuggestion.id}`);
      } else {
        onSearchSubmit(searchTerm);
      }
      setIsOpen(false);
      return;
    }
    if (!isOpen || suggestions.length === 0) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : prev));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : -1));
        break;
      case 'Escape':
        setIsOpen(false);
        setSelectedIndex(-1);
        inputRef.current?.blur();
        break;
    }
  };

  // Handle suggestion click
  const handleSuggestionClick = (suggestion: SearchSuggestion) => {
    onSearchChange(suggestion.name);
    setIsOpen(false);
    setSelectedIndex(-1);
    router.push(`/products/${suggestion.slug || suggestion.id}`);
  };

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (suggestionsRef.current && !suggestionsRef.current.contains(event.target as Node) && !inputRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
        setSelectedIndex(-1);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative w-full" ref={suggestionsRef}>
      <div className="relative">
        <Input
          ref={inputRef}
          type="text"
          value={searchTerm}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (suggestions.length > 0 || brandSuggestions.length > 0) setIsOpen(true);
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className={`pl-4 pr-10 ${className}`}
        />
        {isLoading && <Loader2 className="absolute right-3.5 top-1/2 size-[18px] -translate-y-1/2 animate-spin text-ink-muted" />}
      </div>

      {/* Suggestions Dropdown */}
      {isOpen && (suggestions.length > 0 || brandSuggestions.length > 0) && (
        <div className="absolute top-full left-0 right-0 z-50 mt-1.5 max-h-96 overflow-y-auto rounded-[8px] border border-line bg-surface pastel:rounded-[18px]">
          {/* Brands first (added after the port): the brand's page, and its categories on it. */}
          {brandSuggestions.length > 0 && (
            <section aria-label="Brands" className="border-b border-line bg-paper px-3.5 py-2.5">
              <h3 className="text-[12px] font-extrabold uppercase tracking-[0.06em] text-ink-muted">Brands</h3>
              <ul className="mt-1 flex flex-col gap-2">
                {brandSuggestions.map((brand) => (
                  <li key={brand.slug} className="flex flex-col gap-1.5">
                    <Link
                      href={brandPath(brand.slug)}
                      onClick={() => setIsOpen(false)}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-[8px] px-1 text-ink no-underline transition-colors hover:text-brand-strong pastel:rounded-full"
                    >
                      <span className="truncate text-[15px] font-bold">{brand.name}</span>
                      <span className="shrink-0 text-[13px] text-ink-muted">
                        {brand.productCount} product{brand.productCount === 1 ? '' : 's'}
                      </span>
                    </Link>
                    {brand.categories.length > 0 && (
                      <ul aria-label={`${brand.name} categories`} className="flex flex-wrap gap-1.5 pb-1">
                        {brand.categories.map((category) => (
                          <li key={category}>
                            <Link
                              href={brandCategoryPath(brand.slug, category)}
                              onClick={() => setIsOpen(false)}
                              className="inline-flex min-h-9 items-center rounded-full border border-line bg-surface px-3 text-[13px] font-semibold text-ink-soft no-underline transition-colors hover:border-brand hover:text-ink"
                            >
                              {category}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {suggestions.map((suggestion, index) => (
            <Link
              key={suggestion.id}
              href={`/products/${suggestion.slug || suggestion.id}`}
              className={`block cursor-pointer border-b border-line px-3.5 py-2.5 text-ink no-underline transition-colors last:border-b-0 hover:bg-paper-hover ${
                index === selectedIndex ? 'bg-paper-hover' : ''
              }`}
              onClick={() => handleSuggestionClick(suggestion)}
            >
              <div className="flex items-center gap-3">
                <ProductImage
                  name={suggestion.name}
                  category={suggestion.category}
                  image={suggestion.image}
                  iconSize={20}
                  className="size-10 shrink-0 rounded-[8px]"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-bold">{suggestion.name}</div>
                  <div className="flex items-center gap-2 text-[13px] text-ink-muted">
                    {suggestion.category && <span>{suggestion.category}</span>}
                    {suggestion.category && <span aria-hidden="true">·</span>}
                    <span>{priceLabel(suggestion)}</span>
                  </div>
                </div>
              </div>
            </Link>
          ))}

          {/* View all results link */}
          <Link
            href={scopedSearchHref(scope, searchTerm)}
            className="block border-t border-line px-4 py-3 text-center text-[15px] font-bold text-ink underline underline-offset-2 transition-colors hover:bg-paper-hover hover:text-brand-strong"
            onClick={() => setIsOpen(false)}
          >
            View all results for &ldquo;{searchTerm}&rdquo;
          </Link>
        </div>
      )}
    </div>
  );
}
