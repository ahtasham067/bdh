'use client';

import { useEffect, useRef, useState } from 'react';
import { inkButton, inkLink } from '@/components/ink/button';
import { ChipRow } from '@/components/ink/chip-row';
import { Notice } from '@/components/ink/notice';
import { InkProductCard, productListing, type InkProduct } from '@/components/ink/product-card';
import { ProductSearchField } from '@/components/ink/product-search-field';
import { StoreShell } from '@/components/ink/store-shell';
import { ViewToggle } from '@/components/ink/view-toggle';
import { BrandTiles } from '@/components/home/brand-tiles';
import { FeaturedRail } from '@/components/home/featured-rail';
import { HomeHero } from '@/components/home/hero';
import { cardFills, sectionTitle } from '@/components/ink/section-styles';
import { TrustRow } from '@/components/home/trust-row';
import { VisitUs } from '@/components/home/visit-us';
import { WhatsAppBand } from '@/components/home/whatsapp-band';
import { useCategories, type LoadedCategory } from '@/hooks/use-categories';
import { useProductView } from '@/hooks/use-product-view';
import { useSearchEvent } from '@/hooks/use-search-event';
import { listingPrice } from '@/lib/client/purchase';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { isPlaceholderImage } from '@/lib/images';
import type { BrandSummary } from '@/lib/brands';
import type { ProductView } from '@/lib/product-view';
import type { StoreHours } from '@/lib/store-hours';
import { cn } from '@/lib/utils';

const LOAD_PRODUCTS = { action: 'load the products' };

interface Product extends InkProduct {
  originalPrice?: number;
}

interface HomeProps {
  /** The products the admin features, loaded by the server page. */
  featured?: Product[];
  /** The first page of all products, loaded by the server page. */
  initial?: { products: Product[]; pagination: { currentPage: number; totalPages: number; totalCount: number } } | null;
  /** The categories, loaded by the server page (null when it couldn't: the browser loads them). */
  initialCategories?: LoadedCategory[] | null;
  /** Cards or list, from the customer's last choice (the server reads the cookie). */
  initialView?: ProductView;
  /** The opening hours (the server page loads them with the settings). */
  storeHours?: StoreHours;
  /** The brands, for "Shop by brand" (null when they couldn't be loaded: no section). */
  brands?: BrandSummary[] | null;
}

export default function Home({ initial, featured = [], initialCategories, initialView = 'grid', storeHours, brands = null }: HomeProps) {
  const [view, setView] = useProductView(initialView);
  const { categories, status: categoriesStatus, error: categoriesError, retry: retryCategories } = useCategories(initialCategories);
  const [loading, setLoading] = useState(!initial);
  const [filteredProducts, setFilteredProducts] = useState<Product[]>(initial?.products ?? []);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchTerm, setSearchTerm] = useState<string>('');
  useSearchEvent(searchTerm);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [currentPage, setCurrentPage] = useState(initial?.pagination.currentPage ?? 1);
  const [totalPages, setTotalPages] = useState(initial?.pagination.totalPages ?? 1);
  const [totalCount, setTotalCount] = useState(initial?.pagination.totalCount ?? 0);
  // The server's first page (all categories, no search) stands until a filter changes.
  const skipFirstLoad = useRef(Boolean(initial));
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

    const nextCurrentPage = data.pagination?.currentPage || page;
    const nextTotalPages = data.pagination?.totalPages || 1;

    setCurrentPage(nextCurrentPage);
    setTotalPages(nextTotalPages);
    setTotalCount(data.pagination?.totalCount ?? productsArray.length);

    setFilteredProducts((prev) => {
      if (!append) return productsArray;
      const seen = new Set(prev.map((p) => p.id));
      const deduped = productsArray.filter((p: Product) => !seen.has(p.id));
      return [...prev, ...deduped];
    });
  };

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
        setFilteredProducts([]);
        setCurrentPage(1);
        setTotalPages(1);
        await fetchProducts({ page: 1, append: false });
      } catch (error) {
        setFilteredProducts([]);
        setLoadError(thrownErrorMessage(error, LOAD_PRODUCTS));
      } finally {
        setLoading(false);
      }
    };

    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategory, searchTerm, reloadKey]);

  // The banner's collage: photos of the featured products first, then of the first page's.
  const firstPage = initial?.products ?? [];
  const pool = [...featured, ...firstPage.filter((product) => !featured.some((item) => item.id === product.id))];
  const showcase = [...pool.filter((product) => !isPlaceholderImage(product.image)), ...pool.filter((product) => isPlaceholderImage(product.image))].slice(
    0,
    3,
  );
  // The deal card: the first featured product on sale, else the first featured one.
  const onSale = (product: Product) => {
    const display = listingPrice(product);
    return display.originalPrice !== null && display.originalPrice > display.price;
  };
  const deal = featured.find(onSale) ?? featured[0] ?? null;

  return (
    <StoreShell categories={categories.map((category) => category.name)}>
      <HomeHero
        categories={categories}
        categoriesStatus={categoriesStatus}
        categoriesError={categoriesError}
        onRetryCategories={retryCategories}
        showcase={showcase}
        deal={deal}
      />
      <TrustRow />
      <BrandTiles brands={brands} />
      <FeaturedRail products={featured} />

      {/* On the page's blue like the sections around it (DESIGN.md §12): no panel. */}
      <div className="ink-container mt-9 lg:mt-11">
        <section id="shop" aria-labelledby="shop-title" className="flex scroll-mt-[150px] flex-col lg:scroll-mt-[96px]">
          {/* Title and count, with cards / list and the name search beside them on wide screens and below on narrow ones. */}
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
            <div className="flex flex-col gap-1">
              <h2 id="shop-title" className={sectionTitle}>
                Shop our products
              </h2>
              <p className="min-h-5 text-[14px] font-semibold text-ink-muted">
                {!loading && filteredProducts.length > 0 && `Showing ${filteredProducts.length} of ${totalCount} product${totalCount !== 1 ? 's' : ''}`}
              </p>
            </div>
            <div className="flex items-center gap-3 max-lg:flex-row-reverse max-lg:justify-end">
              <ViewToggle view={view} onChange={setView} />
              <ProductSearchField value={searchTerm} onChange={setSearchTerm} className="min-w-0 max-lg:flex-1 lg:w-[420px]" />
            </div>
          </div>

          {/* Category filter pills: one scrolling row on narrow screens, wrapping on wide ones; past 12, "+N more". */}
          <ChipRow
            label="Filter by category"
            className="mb-4 mt-3.5 lg:mb-5 lg:mt-[18px]"
            chips={[{ key: 'All', name: 'All' }, ...categories.map((category) => ({ key: `${category.id}-${category.name}`, name: category.name }))].map(
              ({ key, name }) => ({
                key,
                active: selectedCategory === name,
                node: (
                  <button
                    type="button"
                    aria-pressed={selectedCategory === name}
                    onClick={() => setSelectedCategory(name)}
                    // White pills without a rim on the blue; the chosen one navy.
                    className={inkButton({ tone: 'control', size: 'pill', className: 'shrink-0 border-transparent font-extrabold' })}
                  >
                    {name}
                  </button>
                ),
              }),
            )}
          />

          {loading ? (
            <p className="py-12 text-center text-ink-muted">Loading products...</p>
          ) : loadError ? (
            <Notice tone="error">
              {loadError}{' '}
              <button type="button" onClick={() => setReloadKey((key) => key + 1)} className={inkLink}>
                Try again
              </button>
            </Notice>
          ) : filteredProducts.length === 0 ? (
            <p className="py-12 text-center text-[16px] text-ink-muted">No products found in this category</p>
          ) : (
            <div data-view={view} className={cn(productListing(view), view === 'grid' && ['xl:gap-5', cardFills])}>
              {filteredProducts.map((product, index) => (
                <InkProductCard key={`${product.id}-${index}`} {...product} index={index} layout={view} />
              ))}
            </div>
          )}

          {!loading && moreError && (
            <Notice tone="error" className="mt-4">
              {moreError}
            </Notice>
          )}

          {!loading && filteredProducts.length > 0 && currentPage < totalPages ? (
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
                className: 'mt-[26px] self-center border-[2.5px] border-pastel-pink-line px-7 font-black text-ink hover:bg-pastel-pink-soft hover:text-ink',
              })}
            >
              {loadingMore ? 'Loading...' : 'Show more products'}
            </button>
          ) : null}
        </section>
      </div>

      <WhatsAppBand />
      <VisitUs storeHours={storeHours} />
    </StoreShell>
  );
}
