'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { inkButton, inkLink } from '@/components/ink/button';
import { Notice } from '@/components/ink/notice';
import { PageHead } from '@/components/ink/page-head';
import { InkProductCard, productListing, type InkProduct } from '@/components/ink/product-card';
import { ProductSearchField } from '@/components/ink/product-search-field';
import { cardFills } from '@/components/ink/section-styles';
import { StoreShell } from '@/components/ink/store-shell';
import { ViewToggle } from '@/components/ink/view-toggle';
import { useCategories, type LoadedCategory } from '@/hooks/use-categories';
import { useProductView } from '@/hooks/use-product-view';
import { useSearchEvent } from '@/hooks/use-search-event';
import { categoryPath } from '@/lib/categories';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import type { ProductView } from '@/lib/product-view';
import { cn } from '@/lib/utils';
import { BRAND } from '@/lib/brand';

const LOAD_PRODUCTS = { action: 'load the products' };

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
  /** An old /products?category= link to a category that no longer exists: said so, all products shown. */
  missingCategory?: string;
  initial?: InitialProducts | null;
  /** The categories, loaded by the server page (null when it couldn't: the browser loads them). */
  initialCategories?: LoadedCategory[] | null;
  /** Cards or list, from the customer's last choice (the server reads the cookie). */
  initialView?: ProductView;
}

function ProductsPageContent({ category, missingCategory, initial, initialCategories, initialView = 'grid' }: ProductsPageProps) {
  const [view, setView] = useProductView(initialView);
  const searchParams = useSearchParams();
  const [products, setProducts] = useState<Product[]>(initial?.products ?? []);
  const { categories, status: categoriesStatus, error: categoriesError, retry: retryCategories } = useCategories(initialCategories);
  const selectedCategory = category?.name ?? 'All';
  // The header search and "View all results" link here with `?search=`.
  const [searchTerm, setSearchTerm] = useState<string>(searchParams.get('search') || '');
  useSearchEvent(searchTerm, category?.name);
  const [loading, setLoading] = useState(!initial);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [currentPage, setCurrentPage] = useState(initial?.pagination.currentPage ?? 1);
  const [totalPages, setTotalPages] = useState(initial?.pagination.totalPages ?? 1);
  // The server's first page stands until the search or a reload asks for another.
  const skipFirstLoad = useRef(Boolean(initial) && !searchTerm.trim());

  const fetchProducts = async ({ page, append }: { page: number; append: boolean }) => {
    const params = new URLSearchParams({
      page: page.toString(),
      perPage: '20',
      // Sizes price the cards of products that have them.
      include_sizes: 'true',
    });

    if (selectedCategory !== 'All') {
      params.append('category', selectedCategory);
    }

    if (searchTerm.trim()) {
      params.append('search', searchTerm.trim());
    }

    const res = await fetch(`/api/products?${params.toString()}`);
    if (!res.ok) throw new UserFacingError(await responseErrorMessage(res, LOAD_PRODUCTS));
    const data = await res.json();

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

  // Keep the search in sync with the URL (the header search links here with `?search=`).
  useEffect(() => {
    setSearchTerm(searchParams.get('search') || '');
  }, [searchParams]);

  // Fetch products when the search changes (reset to page 1).
  useEffect(() => {
    if (skipFirstLoad.current) {
      skipFirstLoad.current = false;
      return;
    }
    const run = async () => {
      try {
        setLoading(true);
        setLoadError('');
        setMoreError('');
        setProducts([]);
        setCurrentPage(1);
        setTotalPages(1);
        await fetchProducts({ page: 1, append: false });
      } catch (error) {
        setProducts([]);
        setLoadError(thrownErrorMessage(error, LOAD_PRODUCTS));
      } finally {
        setLoading(false);
      }
    };

    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm, reloadKey]);

  // Category pills are links: each category has its own page (crawlable, shareable).
  const filterPills = [
    { key: 'All', name: 'All', label: 'All products', href: '/products' },
    ...categories.map((entry) => ({ key: `${entry.id}-${entry.name}`, name: entry.name, label: entry.name, href: categoryPath(entry.name) })),
  ];

  const title = category ? category.name : 'Stationery & School Supplies in Sahiwal';
  const lead = category
    ? category.description?.trim() || `Browse ${category.name.toLowerCase()} at ${BRAND.name}, Sahiwal.`
    : 'Browse our full range of quality stationery and general store items. Find everything you need for your home, office and school.';

  return (
    <>
      <PageHead
        title={title}
        lead={lead}
        breadcrumbs={category ? [{ name: 'Home', href: '/' }, { name: 'Products', href: '/products' }, { name: category.name }] : undefined}
      />

      <section className="ink-container flex flex-col gap-7 pb-20 pt-10 lg:pt-12">
        <div className="flex flex-col gap-3">
          <p id="category-filter" className="text-[16px] font-extrabold">
            Filter by category
          </p>
          {/* One scrolling row on narrow screens, wrapping on wide ones (as on the home page). */}
          <nav
            aria-labelledby="category-filter"
            className="scrollbar-hide -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0"
          >
            {filterPills.map(({ key, name, label, href }) => {
              const active = selectedCategory === name;
              return (
                <Link
                  key={key}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  // White pills without a rim on the blue, the chosen one navy (as on the home page).
                  className={cn(
                    inkButton({ tone: 'control', size: 'pill' }),
                    'shrink-0 border-transparent font-extrabold no-underline',
                    active && 'bg-brand text-on-brand hover:bg-brand-hover hover:text-on-brand',
                  )}
                >
                  {label}
                </Link>
              );
            })}
            {categoriesStatus === 'loading' &&
              Array.from({ length: 3 }, (_, index) => (
                <span key={index} aria-hidden="true" className="h-11 w-28 shrink-0 animate-pulse rounded-full bg-surface" />
              ))}
          </nav>
          {categoriesStatus === 'error' && (
            <Notice tone="error">
              {categoriesError}{' '}
              <button type="button" onClick={retryCategories} className={inkLink}>
                Try again
              </button>
            </Notice>
          )}
          {missingCategory && (
            <Notice tone="info">
              The category &ldquo;{missingCategory}&rdquo; is no longer available. Showing all products.
            </Notice>
          )}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          {/* Side by side from 640px: the search gives way, so the count and the toggle keep their room. */}
          <ProductSearchField value={searchTerm} onChange={setSearchTerm} className="min-w-0 sm:max-w-[480px] sm:flex-1" />
          <div className="flex items-center justify-between gap-4 sm:shrink-0 sm:justify-end">
            {!loading && products.length > 0 && (
              <p className="shrink-0 text-[15px] font-semibold text-ink-muted">
                Showing {products.length} product{products.length !== 1 ? 's' : ''}
              </p>
            )}
            <ViewToggle view={view} onChange={setView} className="ml-auto sm:ml-0" />
          </div>
        </div>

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
          <p className="py-12 text-center text-[18px] text-ink-muted">
            {searchTerm.trim() || category ? 'No products found matching your search' : 'No products found'}
          </p>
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
                await fetchProducts({ page: currentPage + 1, append: true });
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
      <ProductsPageContent {...props} />
    </StoreShell>
  );
}
