'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ActiveFilters, ClearFiltersLink, type ActiveFilter } from '@/components/ink/active-filters';
import { inkButton, inkLink } from '@/components/ink/button';
import { ChipRow } from '@/components/ink/chip-row';
import { Notice } from '@/components/ink/notice';
import { PageHead } from '@/components/ink/page-head';
import { InkProductCard, productListing, type InkProduct } from '@/components/ink/product-card';
import { ListingFilters } from '@/components/ink/listing-filters';
import { ProductSearchField } from '@/components/ink/product-search-field';
import { cardFills } from '@/components/ink/section-styles';
import { StoreShell } from '@/components/ink/store-shell';
import { ViewToggle } from '@/components/ink/view-toggle';
import { FilterIcon } from '@/components/ink/icons';
import { useCategories, type LoadedCategory } from '@/hooks/use-categories';
import { useProductView } from '@/hooks/use-product-view';
import { useBrands } from '@/hooks/use-brands';
import { useSearchEvent } from '@/hooks/use-search-event';
import { brandCategoryPath, brandPath, BRANDS_PATH, type BrandCategory, type BrandMatch, type BrandSummary } from '@/lib/brands';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import type { ProductView } from '@/lib/product-view';
import { cn } from '@/lib/utils';
import { BRAND } from '@/lib/brand';
import { DEFAULT_SORT, listingFiltersFrom, type ListingSort, type PriceRange } from '@/lib/listing-filters';
import { parseSearchTerm, productListHref } from '@/lib/listing-query';

const LOAD_PRODUCTS = { action: 'load the products' };

/** How long typing rests before the list searches (and the address follows). */
const SEARCH_DELAY_MS = 300;

interface Product extends InkProduct {
  originalPrice?: number;
}

/** The first page of products, loaded by the server page. */
export interface InitialProducts {
  products: Product[];
  pagination: { currentPage: number; totalPages: number; totalCount?: number };
}

interface ProductsPageProps {
  /** A category page (/categories/[slug]): the list is that category's. */
  category?: { name: string; description?: string | null };
  /** A brand's page (/brands/[slug]): its products, with the categories that hold them as filters. */
  brand?: { name: string; slug: string; description?: string | null; categories: BrandCategory[] };
  /** An old /products?category= link to a category that no longer exists: said so, all products shown. */
  missingCategory?: string;
  initial?: InitialProducts | null;
  /** The categories, loaded by the server page (null when it couldn't: the browser loads them). */
  initialCategories?: LoadedCategory[] | null;
  /** Cards or list, from the customer's last choice (the server reads the cookie). */
  initialView?: ProductView;
  /**
   * The brands with products on sale here (all products, or this category), as filter chips
   * (`?brand=<slug>`); null or empty: no brand row.
   */
  brandOptions?: BrandSummary[] | null;
  /** The brand chosen with `?brand=` (its slug): any brand with products on sale. */
  brandFilter?: string;
  /** That brand's name, for its filter chip. */
  brandFilterName?: string;
  /** The search the server's first page ran (`?search=`, checked), '' for none. */
  initialSearch?: string;
}

function ProductsPageContent({
  category,
  brand,
  missingCategory,
  initial,
  initialCategories,
  initialView = 'grid',
  brandOptions,
  brandFilter = '',
  brandFilterName,
  initialSearch = '',
}: ProductsPageProps) {
  const [view, setView] = useProductView(initialView);
  const searchParams = useSearchParams();
  const [products, setProducts] = useState<Product[]>(initial?.products ?? []);
  const { categories, status: categoriesStatus, error: categoriesError, retry: retryCategories } = useCategories(initialCategories);
  // On a brand's page the category pills filter its products in place (`?category=` keeps the choice,
  // so a brand's category can be linked to, e.g. from the header's suggestions).
  const [brandCategory, setBrandCategory] = useState(() => {
    const requested = searchParams.get('category');
    return brand && requested && brand.categories.some((entry) => entry.name === requested) ? requested : 'All';
  });
  // The sort and price range (lib/listing-filters.ts), from the address; the server's first page has them.
  const [sort, setSort] = useState<ListingSort>(() => listingFiltersFrom(searchParams).sort);
  const [price, setPrice] = useState<PriceRange>(() => listingFiltersFrom(searchParams).price);
  const selectedCategory = brand ? brandCategory : (category?.name ?? 'All');
  // The brands, for "Shop by brand" on the product list and a search that names a brand.
  const brands = useBrands();
  // The search: what the field holds, and (once typing rests) what the list runs, kept in the address
  // as `?search=` so a search can be linked to, reloaded and gone back to. The header search and
  // "View all results" link here with it.
  const urlSearch = parseSearchTerm(searchParams.get('search'));
  const [searchInput, setSearchInput] = useState(urlSearch);
  const [search, setSearch] = useState(urlSearch);
  // The address changed from outside (a link here with another search): the field and the list follow.
  const [seenUrlSearch, setSeenUrlSearch] = useState(urlSearch);
  if (urlSearch !== seenUrlSearch) {
    setSeenUrlSearch(urlSearch);
    if (urlSearch !== search) {
      setSearchInput(urlSearch);
      setSearch(urlSearch);
    }
  }
  useEffect(() => {
    const next = parseSearchTerm(searchInput);
    if (next === search) return;
    // Clearing the field shows everything at once; typing waits for a pause.
    const timer = setTimeout(() => setSearch(next), next === '' ? 0 : SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput, search]);
  useSearchEvent(search, category?.name);
  const [loading, setLoading] = useState(!initial);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [currentPage, setCurrentPage] = useState(initial?.pagination.currentPage ?? 1);
  const [totalPages, setTotalPages] = useState(initial?.pagination.totalPages ?? 1);
  // The server's first page stands until the search or a reload asks for another; it ran the search the
  // address holds, unless the address changed since (Back to an entry whose search was typed here).
  const skipFirstLoad = useRef(Boolean(initial) && initialSearch === urlSearch);
  // Each load's number: a reply to an older one (the customer typed on meanwhile) is dropped.
  const latestRequest = useRef(0);

  const fetchProducts = async ({ page, append, request }: { page: number; append: boolean; request: number }) => {
    const params = new URLSearchParams({
      page: page.toString(),
      perPage: '20',
      // Sizes price the cards of products that have them.
      include_sizes: 'true',
    });

    if (selectedCategory !== 'All') {
      params.append('category', selectedCategory);
    }
    if (brand) params.append('brand', brand.slug);
    else if (brandFilter) params.append('brand', brandFilter);

    if (search) params.append('search', search);
    if (sort !== DEFAULT_SORT) params.append('sort', sort);
    if (price.min !== null) params.append('minPrice', String(price.min));
    if (price.max !== null) params.append('maxPrice', String(price.max));

    const res = await fetch(`/api/products?${params.toString()}`);
    if (!res.ok) throw new UserFacingError(await responseErrorMessage(res, LOAD_PRODUCTS));
    const data = await res.json();
    if (request !== latestRequest.current) return;

    const productsArray = data.products && Array.isArray(data.products) ? data.products : Array.isArray(data) ? data : [];

    setCurrentPage(data.pagination?.currentPage || page);
    setTotalPages(data.pagination?.totalPages || 1);

    setProducts((prev) => {
      if (!append) return productsArray;
      const seen = new Set(prev.map((p) => p.id));
      const deduped = productsArray.filter((p: Product) => !seen.has(p.id));
      return [...prev, ...deduped];
    });
  };

  // Fetch products when the search changes (reset to page 1).
  useEffect(() => {
    if (skipFirstLoad.current) {
      skipFirstLoad.current = false;
      return;
    }
    const request = ++latestRequest.current;
    const run = async () => {
      try {
        setLoading(true);
        setLoadError('');
        setMoreError('');
        setProducts([]);
        setCurrentPage(1);
        setTotalPages(1);
        await fetchProducts({ page: 1, append: false, request });
      } catch (error) {
        if (request !== latestRequest.current) return;
        setProducts([]);
        setLoadError(thrownErrorMessage(error, LOAD_PRODUCTS));
      } finally {
        if (request === latestRequest.current) setLoading(false);
      }
    };

    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, reloadKey, brandCategory, sort, price.min, price.max]);

  // The filters go into the address (replaced, not pushed: Back leaves the page), so a filtered list
  // can be shared and survives a reload. The canonical stays the page's own address.
  useEffect(() => {
    const next = new URLSearchParams(window.location.search);
    const set = (name: string, value: string | null) => (value === null ? next.delete(name) : next.set(name, value));
    set('search', search || null);
    set('sort', sort === DEFAULT_SORT ? null : sort);
    set('min', price.min === null ? null : String(price.min));
    set('max', price.max === null ? null : String(price.max));
    if (brand) set('category', brandCategory === 'All' ? null : brandCategory);
    const query = next.toString();
    const target = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
    if (target !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(window.history.state, '', target);
  }, [search, sort, price.min, price.max, brandCategory, brand]);

  // Category pills are links: each category has its own page (crawlable, shareable). They keep the brand
  // and the search, so the filters combine.
  const filterPills = [
    { key: 'All', name: 'All', label: 'All products', href: productListHref({ brand: brandFilter, search }) },
    ...categories.map((entry) => ({
      key: `${entry.id}-${entry.name}`,
      name: entry.name,
      label: entry.name,
      href: productListHref({ category: entry.name, brand: brandFilter, search }),
    })),
  ];

  const title = brand ? brand.name : category ? category.name : 'Stationery & School Supplies in Sahiwal';
  const lead = brand
    ? brand.description?.trim() || `${brand.name} products at ${BRAND.name}, Sahiwal, by category.`
    : category
      ? category.description?.trim() || `Browse ${category.name.toLowerCase()} at ${BRAND.name}, Sahiwal.`
      : 'Browse our full range of quality stationery and general store items. Find everything you need for your home, office and school.';
  const crumbs = brand
    ? [{ name: 'Home', href: '/' }, { name: 'Brands', href: BRANDS_PATH }, { name: brand.name }]
    : category
      ? [{ name: 'Home', href: '/' }, { name: 'Products', href: '/products' }, { name: category.name }]
      : undefined;
  const brandTotal = brand ? brand.categories.reduce((sum, entry) => sum + entry.productCount, 0) : 0;
  // Brands with products on sale: a search that names one.
  const brandsOnSale = brands.filter((entry) => entry.productCount > 0);
  // The brand chips: the brands with products on sale in this list (all products or this category).
  const filterBrands = (brandOptions ?? []).filter((entry) => entry.productCount > 0);
  const term = search.toLowerCase();
  // A search that names a brand: its page and its categories (GET /api/brands?search=), shortly after
  // typing rests. The brand list stands in until they arrive.
  const [brandMatches, setBrandMatches] = useState<{ term: string; brands: BrandMatch[] } | null>(null);
  useEffect(() => {
    if (brand || term.length < 2) return;
    let active = true;
    const timer = setTimeout(() => {
      fetch(`/api/brands?search=${encodeURIComponent(term)}`, { cache: 'no-store' })
        .then((response) => (response.ok ? response.json() : []))
        .then((data: unknown) => {
          if (active && Array.isArray(data)) setBrandMatches({ term, brands: data as BrandMatch[] });
        })
        .catch(() => {});
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [term, brand]);
  const namedBrands: Array<BrandMatch | (typeof brandsOnSale)[number]> =
    !brand && term.length >= 2
      ? brandMatches?.term === term
        ? brandMatches.brands
        : brandsOnSale.filter((entry) => entry.name.toLowerCase().includes(term))
      : [];
  // The filters this list runs, each removable (the rest stay): its category, its brand, its search.
  const activeCategory = brand ? (brandCategory !== 'All' ? brandCategory : null) : (category?.name ?? null);
  const activeBrand = brand ? { slug: brand.slug, name: brand.name } : brandFilter ? { slug: brandFilter, name: brandFilterName || brandFilter } : null;
  const clearSearch = () => {
    setSearchInput('');
    setSearch('');
  };
  const activeFilters: ActiveFilter[] = [];
  if (activeCategory) {
    activeFilters.push({
      key: 'category',
      label: 'Category',
      value: activeCategory,
      // On a brand's page its category pills filter in place; elsewhere the category is the page.
      remove: brand ? { onRemove: () => setBrandCategory('All') } : { href: productListHref({ brand: brandFilter, search }) },
    });
  }
  if (activeBrand) {
    activeFilters.push({ key: 'brand', label: 'Brand', value: activeBrand.name, remove: { href: productListHref({ category: activeCategory, search }) } });
  }
  if (search) activeFilters.push({ key: 'search', label: 'Search', value: search, remove: { onRemove: clearSearch } });
  const priced = price.min !== null || price.max !== null;
  // Phones keep the filters behind a "Filters" button (closed at first, as on the server), with the
  // number of filters on; from 1024 they are always out.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = (activeCategory ? 1 : 0) + (brandFilter ? 1 : 0) + (priced ? 1 : 0);
  const collapsed = !filtersOpen && 'max-lg:hidden';
  const emptyMessage = priced
    ? 'No products found in this price range'
    : search
      ? 'No products found matching your search'
      : activeBrand && activeCategory
        ? `No ${activeBrand.name} products in ${activeCategory}`
        : category
          ? 'No products found matching your search'
          : 'No products found';

  const pill = (active: boolean) =>
    cn(
      inkButton({ tone: 'control', size: 'pill' }),
      'shrink-0 border-transparent font-extrabold no-underline',
      active && 'bg-brand text-on-brand hover:bg-brand-hover hover:text-on-brand',
    );

  return (
    <>
      <PageHead title={title} lead={lead} breadcrumbs={crumbs} />

      <section className="ink-container flex flex-col gap-7 pb-20 pt-10 lg:pt-12">
        {/* The controls. On phones: the search (with the Filters button) first, then the filters chosen,
            then the filters themselves when opened; from 1024 every filter shows, in this order. */}
        <div className="flex flex-col gap-7">
          <div id="listing-filters" className={cn('flex flex-col gap-7 max-lg:order-3', collapsed)}>
            {brand ? (
              // The brand's categories, each with its count: they filter the brand's products here.
              <div className="flex flex-col gap-3">
                <h2 id="brand-categories" className="text-[16px] font-extrabold">
                  {brand.categories.length > 0 ? `${brand.name} by category` : `No ${brand.name} products on sale right now`}
                </h2>
                {brand.categories.length > 0 && (
                  <ChipRow
                    labelledBy="brand-categories"
                    chips={[{ name: 'All', productCount: brandTotal }, ...brand.categories].map((entry) => ({
                      key: entry.name,
                      active: brandCategory === entry.name,
                      node: (
                        <button
                          type="button"
                          aria-pressed={brandCategory === entry.name}
                          onClick={() => setBrandCategory(entry.name)}
                          className={pill(brandCategory === entry.name)}
                        >
                          {entry.name === 'All' ? 'All categories' : entry.name}
                          <span className="font-semibold opacity-80">{entry.productCount}</span>
                        </button>
                      ),
                    }))}
                  />
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <p id="category-filter" className="text-[16px] font-extrabold">
                  Filter by category
                </p>
                {/* One scrolling row on narrow screens, wrapping on wide ones; past 12, "+N more" (as on the home page). */}
                <ChipRow
                  as="nav"
                  labelledBy="category-filter"
                  chips={[
                    ...filterPills.map(({ key, name, label, href }) => {
                      const active = selectedCategory === name;
                      return {
                        key,
                        active,
                        node: (
                          <Link
                            href={href}
                            aria-current={active ? 'page' : undefined}
                            // White pills without a rim on the blue, the chosen one navy (as on the home page).
                            className={pill(active)}
                          >
                            {label}
                          </Link>
                        ),
                      };
                    }),
                    ...(categoriesStatus === 'loading'
                      ? Array.from({ length: 3 }, (_, index) => ({
                          key: `loading-${index}`,
                          node: <span aria-hidden="true" className="h-11 w-28 shrink-0 animate-pulse rounded-full bg-surface" />,
                        }))
                      : []),
                  ]}
                />
                {categoriesStatus === 'error' && (
                  <Notice tone="error">
                    {categoriesError}{' '}
                    <button type="button" onClick={retryCategories} className={inkLink}>
                      Try again
                    </button>
                  </Notice>
                )}
              </div>
            )}

            {/* Brand filter: the brands with products on sale here, as chips (`?brand=`); past 12, "+N more". */}
            {!brand && filterBrands.length > 0 && (
              <div className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-4">
                  <p id="brand-filter" className="text-[16px] font-extrabold">
                    Filter by brand
                  </p>
                  <Link href={BRANDS_PATH} className={cn(inkLink, 'inline-flex min-h-11 shrink-0 items-center text-[15px]')}>
                    All brands
                  </Link>
                </div>
                <ChipRow
                  as="nav"
                  labelledBy="brand-filter"
                  chips={[
                    { key: 'all', slug: '', name: category ? `All in ${category.name}` : 'All brands', count: null as number | null },
                    ...filterBrands.map((entry) => ({ key: entry.id, slug: entry.slug, name: entry.name, count: entry.productCount as number | null })),
                  ].map((entry) => {
                    const active = brandFilter === entry.slug;
                    return {
                      key: entry.key,
                      active,
                      node: (
                        <Link
                          href={productListHref({ category: category?.name, brand: entry.slug, search })}
                          aria-current={active ? 'page' : undefined}
                          scroll={false}
                          className={pill(active)}
                        >
                          {entry.name}
                          {entry.count !== null && <span className="font-semibold opacity-80">{entry.count}</span>}
                        </Link>
                      ),
                    };
                  })}
                />
              </div>
            )}
          </div>

          {missingCategory && (
            <Notice tone="info" className="max-lg:order-2">
              The category &ldquo;{missingCategory}&rdquo; is no longer available. Showing all products.
            </Notice>
          )}

          <div className="flex flex-col gap-3 max-lg:order-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            {/* Side by side from 640px: the search gives way, so the count and the toggle keep their room. */}
            <div className="flex min-w-0 gap-2 sm:max-w-[480px] sm:flex-1">
              <ProductSearchField value={searchInput} onChange={setSearchInput} placeholder="Search products..." className="min-w-0 flex-1" />
              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls="listing-filters listing-sort-price"
                onClick={() => setFiltersOpen((open) => !open)}
                className={inkButton({ tone: 'control', size: 'pill', className: 'gap-2 border-transparent px-3.5 font-extrabold lg:hidden' })}
              >
                <FilterIcon size={18} />
                Filters
                {filterCount > 0 && (
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-brand px-1.5 text-[13px] text-on-brand">
                    {filterCount}
                    <span className="sr-only"> chosen</span>
                  </span>
                )}
              </button>
            </div>
            <div className="flex items-center justify-between gap-4 sm:shrink-0 sm:justify-end">
              {!loading && products.length > 0 && (
                <p className="shrink-0 text-[15px] font-semibold text-ink-muted">
                  Showing {products.length} product{products.length !== 1 ? 's' : ''}
                </p>
              )}
              <ViewToggle view={view} onChange={setView} className="ml-auto sm:ml-0" />
            </div>
          </div>

          <div id="listing-sort-price" className={cn('max-lg:order-3', collapsed)}>
            <ListingFilters sort={sort} price={price} onSortChange={setSort} onPriceChange={setPrice} />
          </div>

          <ActiveFilters filters={activeFilters} className="max-lg:order-2" />
        </div>

        {/* A search that names a brand: its page, with all its categories. */}
        {namedBrands.length > 0 && (
          <Notice tone="info" title={namedBrands.length === 1 ? 'A brand matches your search' : 'Brands match your search'}>
            <ul className="flex flex-col gap-2">
              {namedBrands.map((entry) => (
                <li key={entry.id} className="flex flex-col gap-1.5">
                  <span>
                    <Link href={brandPath(entry.slug)} className={inkLink}>
                      {entry.name}
                    </Link>
                    : see all its categories
                  </span>
                  {'categories' in entry && entry.categories.length > 0 && (
                    <ul aria-label={`${entry.name} categories`} className="flex flex-wrap gap-1.5">
                      {entry.categories.map((categoryEntry) => (
                        <li key={categoryEntry.name}>
                          <Link
                            href={brandCategoryPath(entry.slug, categoryEntry.name)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[14px] font-semibold text-ink-soft no-underline transition-colors hover:border-brand hover:text-ink"
                          >
                            {categoryEntry.name}
                            <span className="opacity-70">{categoryEntry.productCount}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </Notice>
        )}

        {/* The listing's heading for the page outline (the cards' names are h3s). */}
        <h2 className="sr-only">Product list</h2>
        {loading ? (
          <p className="py-12 text-center text-[17px] text-ink-muted">Loading products...</p>
        ) : loadError ? (
          <Notice tone="error">
            {loadError}{' '}
            <button type="button" onClick={() => setReloadKey((key) => key + 1)} className={inkLink}>
              Try again
            </button>
          </Notice>
        ) : products.length === 0 ? (
          <div className="flex flex-col items-center gap-4 py-12 text-center">
            <p className="text-[18px] text-ink-muted">{emptyMessage}</p>
            {(activeFilters.length > 0 || priced) && <ClearFiltersLink />}
          </div>
        ) : (
          <div data-view={view} className={cn(productListing(view), view === 'grid' && ['xl:gap-5', cardFills])}>
            {products.map((product, index) => (
              <InkProductCard key={`${product.id}-${index}`} {...product} index={index} layout={view} />
            ))}
          </div>
        )}

        {!loading && moreError && <Notice tone="error">{moreError}</Notice>}

        {!loading && products.length > 0 && currentPage < totalPages ? (
          <button
            type="button"
            onClick={async () => {
              try {
                setLoadingMore(true);
                setMoreError('');
                await fetchProducts({ page: currentPage + 1, append: true, request: latestRequest.current });
              } catch (error) {
                setMoreError(thrownErrorMessage(error, { action: 'load more products' }));
              } finally {
                setLoadingMore(false);
              }
            }}
            disabled={loadingMore}
            className={inkButton({
              tone: 'outline',
              size: 'lg',
              className: 'mt-2 self-center border-[2.5px] border-pastel-pink-line px-7 font-black text-ink hover:bg-pastel-pink-soft hover:text-ink',
            })}
          >
            {loadingMore ? 'Loading...' : 'Show more products'}
          </button>
        ) : null}
      </section>
    </>
  );
}

/**
 * The product list (/products) and a category's page (/categories/[slug]). Both render per request, so
 * `useSearchParams` needs no Suspense boundary; one here let the shell (and the footer) paint before
 * the list streamed in, shifting the page.
 */
export default function ProductsPage(props: ProductsPageProps) {
  return (
    <StoreShell categories={props.initialCategories?.map((entry) => entry.name)}>
      {/* A brand chip (`?brand=`) or a search from the header starts the list afresh, with the server's
          first page for it. */}
      <ProductsPageContent key={`${props.brandFilter ?? ''}|${props.initialSearch ?? ''}`} {...props} />
    </StoreShell>
  );
}
