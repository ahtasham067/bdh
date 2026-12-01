'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Edit2, FileSpreadsheet, Plus, Trash2, X } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { AdminPagination, AdminShell, AdminTitle } from '@/components/ink/admin';
import { inkButton, inkLink } from '@/components/ink/button';
import { Field, NativeSelect } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { InkPill } from '@/components/ink/pill';
import { ProductThumb } from '@/components/ink/product-thumb';
import { inkPanel, inkTable } from '@/components/ink/table';
import { useCategories } from '@/hooks/use-categories';
import { authFetch } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { listingPrice, listingUnitText, type ProductJson } from '@/lib/client/purchase';
import { formatCurrency } from '@/lib/currency';
import { cn } from '@/lib/utils';

const LOAD_PRODUCTS = { action: 'load the products' };
const PER_PAGE = 20;

const SORTS = {
  newest: { label: 'Newest first', sort: '', direction: '' },
  'name-asc': { label: 'Name (A–Z)', sort: 'name', direction: 'asc' },
  'name-desc': { label: 'Name (Z–A)', sort: 'name', direction: 'desc' },
  'price-asc': { label: 'Price (low to high)', sort: 'price', direction: 'asc' },
  'price-desc': { label: 'Price (high to low)', sort: 'price', direction: 'desc' },
  'stock-asc': { label: 'Stock (low to high)', sort: 'stock', direction: 'asc' },
  'stock-desc': { label: 'Stock (high to low)', sort: 'stock', direction: 'desc' },
} as const;
type SortKey = keyof typeof SORTS;

interface Product extends ProductJson {
  category?: string;
  categoryId?: number;
  status?: 'published' | 'draft';
  priceRange?: string | null;
  /** Marked for the Frequently Changing Rates List (sent only when on). */
  rateChangesFrequently?: boolean;
  /** A way it is sold has no weight (asked for with include_weight): delivery counts the default weight. */
  weightMissing?: boolean;
}

/** Pieces in stock (a product with sizes: its sizes'), and whether any runs low. */
function stockOf(product: Product): { pieces: number; low: boolean; sizes: number } {
  const sizes = (product.sizes ?? []).filter((size) => size.status !== 'inactive');
  if (product.hasSizes && sizes.length > 0) {
    return {
      pieces: sizes.reduce((sum, size) => sum + Number(size.stock ?? 0), 0),
      low: sizes.some((size) => Number(size.stock ?? 0) <= 10),
      sizes: sizes.length,
    };
  }
  return { pieces: Number(product.stock ?? 0), low: Number(product.stock ?? 0) <= 10, sizes: 0 };
}

function priceText(product: Product): string {
  const display = listingPrice(product);
  return `${display.from ? 'From ' : ''}${formatCurrency(display.price)}${listingUnitText(display)}`;
}

export default function AdminProductsPage() {
  const { categories } = useCategories();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ totalPages: 1, totalCount: 0 });
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | 'published' | 'draft'>('all');
  const [stock, setStock] = useState<'all' | 'low'>('all');
  // Products without a weight (added with courier delivery): the warning's count and its filter.
  const [weightMissingOnly, setWeightMissingOnly] = useState(false);
  const [missingWeights, setMissingWeights] = useState(0);
  const [categoryId, setCategoryId] = useState('all');
  const [sort, setSort] = useState<SortKey>('newest');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [reload, setReload] = useState(0);

  // Links from the dashboard: ?stock=low, ?status=draft.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('stock') === 'low') setStock('low');
    const requested = params.get('status');
    if (requested === 'published' || requested === 'draft') setStatus(requested);
    if (params.get('weight') === 'missing') setWeightMissingOnly(true);
    setReady(true);
  }, []);

  // The search box asks after a short pause.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    const params = new URLSearchParams({ page: String(page), perPage: String(PER_PAGE), include_sizes: 'true', include_weight: 'true' });
    if (weightMissingOnly) params.set('weightMissing', 'true');
    if (query) params.set('search', query);
    if (status !== 'all') params.set('status', status);
    if (stock === 'low') params.set('stockFilter', 'low_variants');
    if (categoryId !== 'all') params.set('categoryId', categoryId);
    const chosen = SORTS[sort];
    if (chosen.sort) {
      params.set('sort', chosen.sort);
      params.set('direction', chosen.direction);
    }
    setLoading(true);
    authFetch('admin', `/api/products?${params.toString()}`)
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_PRODUCTS));
        const data = await response.json();
        if (!active) return;
        setProducts(Array.isArray(data.products) ? data.products : []);
        setPagination({ totalPages: data.pagination?.totalPages || 1, totalCount: data.pagination?.totalCount || 0 });
        setError('');
      })
      .catch((failure) => {
        if (active) setError(thrownErrorMessage(failure, LOAD_PRODUCTS));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ready, page, query, status, stock, categoryId, sort, reload, weightMissingOnly]);

  // How many products have no weight, whatever the filters (the warning above the list).
  useEffect(() => {
    let active = true;
    authFetch('admin', '/api/products?weightMissing=true&perPage=1&page=1')
      .then(async (response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (active && data) setMissingWeights(Number(data.pagination?.totalCount) || 0);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [reload]);

  const filtered = Boolean(query) || stock !== 'all' || categoryId !== 'all' || status !== 'all' || weightMissingOnly;

  const toggleStatus = async (product: Product) => {
    const next = (product.status ?? 'published') === 'published' ? 'draft' : 'published';
    const action = { action: next === 'published' ? 'publish this product' : 'hide this product' };
    setBusyId(product.id);
    setError('');
    try {
      const response = await authFetch('admin', `/api/products/${product.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: next }),
      });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, action));
      // Under Published or Hidden the product now leaves the list (and its count), so reload it.
      if (status !== 'all') setReload((count) => count + 1);
      else setProducts((current) => current.map((entry) => (entry.id === product.id ? { ...entry, status: next === 'draft' ? 'draft' : undefined } : entry)));
    } catch (failure) {
      setError(thrownErrorMessage(failure, action));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (product: Product) => {
    const action = { action: 'delete this product' };
    setBusyId(product.id);
    setError('');
    try {
      const response = await authFetch('admin', `/api/products/${product.id}`, { method: 'DELETE' });
      if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, action));
      setReload((count) => count + 1);
    } catch (failure) {
      setError(thrownErrorMessage(failure, action));
    } finally {
      setBusyId(null);
    }
  };

  const actions = (product: Product, compact = false) => {
    const published = (product.status ?? 'published') === 'published';
    return (
      <div className={cn('flex flex-wrap gap-2', compact && 'w-full')}>
        <button
          type="button"
          disabled={busyId === product.id}
          onClick={() => toggleStatus(product)}
          className={inkButton({ tone: 'outline', size: 'card', className: cn('px-3', compact && 'grow') })}
        >
          {published ? 'Hide' : 'Publish'}
        </button>
        <Link
          href={`/admin/products/${product.id}`}
          aria-label={`Edit ${product.name}`}
          className={inkButton({ tone: 'outline', size: 'card', className: cn('px-3', compact && 'grow') })}
        >
          <Edit2 size={16} aria-hidden="true" />
          Edit
        </Link>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button
              type="button"
              disabled={busyId === product.id}
              aria-label={`Delete ${product.name}`}
              className={inkButton({ tone: 'control', size: 'card', className: 'w-11 px-0 text-sale' })}
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>Delete product</AlertDialogTitle>
            <AlertDialogDescription>
              Delete {product.name}? It leaves the shop and this list; past orders keep their items. The super admin can restore it from Deleted items.
            </AlertDialogDescription>
            <div className="flex justify-end gap-3">
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => remove(product)} className="bg-sale hover:bg-sale-hover">
                Delete
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  };

  const stockCell = (product: Product) => {
    if (product.trackStockQuantity === false) return <span className="text-ink-muted">Not tracked</span>;
    const { pieces, low, sizes } = stockOf(product);
    return (
      <span className="flex flex-col">
        <span className={cn('font-bold', pieces <= 0 ? 'text-sale' : low ? 'text-tint-amber-ink' : '')}>
          {pieces} {pieces === 1 ? 'piece' : 'pieces'}
        </span>
        {sizes > 0 && (
          <span className="text-[13px] text-ink-muted">
            in {sizes} {sizes === 1 ? 'size' : 'sizes'}
            {low && ' · some low'}
          </span>
        )}
      </span>
    );
  };

  return (
    <AdminShell requires="product.update">
      <AdminTitle
        title="Products"
        lead="Add, edit, publish and delete products. Sizes, prices, packs and stock are set on each product."
        actions={
          <>
            <Link href="/admin/import-export" className={inkButton({ tone: 'outline', size: 'md' })}>
              <FileSpreadsheet size={18} aria-hidden="true" />
              Import / Export
            </Link>
            <Link href="/admin/products/new" className={inkButton({ tone: 'solid', size: 'md' })}>
              <Plus size={18} aria-hidden="true" />
              Add product
            </Link>
          </>
        }
      />

      {missingWeights > 0 && (
        <Notice tone="warning" title={`${missingWeights} ${missingWeights === 1 ? 'product has' : 'products have'} no weight`}>
          Delivery charges count the default weight for them (Store → Delivery charges). Add each product&apos;s weight so customers are charged right.{' '}
          <button
            type="button"
            className={inkLink}
            onClick={() => {
              setWeightMissingOnly((current) => !current);
              setPage(1);
            }}
          >
            {weightMissingOnly ? 'Show all products' : 'Show them'}
          </button>
        </Notice>
      )}

      <div className={inkPanel}>
        <div role="group" aria-label="Visibility" className="flex flex-wrap gap-2">
          {(['all', 'published', 'draft'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              onClick={() => {
                setStatus(value);
                setPage(1);
              }}
              className={inkButton({ tone: 'control', size: 'pill' })}
            >
              {value === 'all' ? 'All' : value === 'published' ? 'Published' : 'Hidden (drafts)'}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Search by name" htmlFor="product-search">
            <Input id="product-search" type="search" placeholder="Search products..." value={search} onChange={(event) => setSearch(event.target.value)} />
          </Field>
          <Field label="Category" htmlFor="category-filter">
            <NativeSelect
              id="category-filter"
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">All categories</option>
              {categories.map((category) => (
                <option key={`${category.id}-${category.name}`} value={String(category.id)}>
                  {category.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Stock" htmlFor="stock-filter">
            <NativeSelect
              id="stock-filter"
              value={stock}
              onChange={(event) => {
                setStock(event.target.value === 'low' ? 'low' : 'all');
                setPage(1);
              }}
            >
              <option value="all">All stock</option>
              <option value="low">Low stock (10 pieces or fewer)</option>
            </NativeSelect>
          </Field>
          <Field label="Sort by" htmlFor="sort">
            <NativeSelect
              id="sort"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value as SortKey);
                setPage(1);
              }}
            >
              {Object.entries(SORTS).map(([key, option]) => (
                <option key={key} value={key}>
                  {option.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {filtered && (
          <div className="border-t border-line pt-4">
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatus('all');
                setStock('all');
                setCategoryId('all');
                setWeightMissingOnly(false);
                setPage(1);
              }}
              className={inkButton({ tone: 'outline', size: 'card' })}
            >
              <X size={16} aria-hidden="true" />
              Clear filters
            </button>
          </div>
        )}
      </div>

      {error && (
        <Notice tone="error">
          {error}{' '}
          <button type="button" onClick={() => setReload((count) => count + 1)} className={inkLink}>
            Try again
          </button>
        </Notice>
      )}

      <section aria-label="Products" className="flex flex-col gap-5">
        {/* Desktop: a table. */}
        <div className="rounded-card border border-line bg-surface p-2 max-md:hidden">
          <div className={inkTable.wrap}>
            <table className={inkTable.table}>
              <thead>
                <tr className={inkTable.headRow}>
                  <th className={inkTable.th}>Product</th>
                  <th className={inkTable.th}>Category</th>
                  <th className={inkTable.th}>Price</th>
                  <th className={inkTable.th}>Stock</th>
                  <th className={inkTable.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && products.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={inkTable.empty}>
                      Loading products...
                    </td>
                  </tr>
                ) : products.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={inkTable.empty}>
                      {filtered ? 'No products match these filters.' : 'No products yet.'}
                    </td>
                  </tr>
                ) : (
                  products.map((product) => (
                    <tr key={product.id} className={cn(inkTable.row, loading && 'opacity-60')}>
                      <td className={inkTable.td}>
                        <span className="flex items-center gap-3">
                          <ProductThumb image={product.image} />
                          <span className="flex min-w-0 flex-wrap items-center gap-2">
                            <Link href={`/admin/products/${product.id}`} className="font-bold text-ink no-underline hover:text-brand-strong">
                              {product.name}
                            </Link>
                            {product.status === 'draft' && <InkPill tone="stone">Hidden</InkPill>}
                            {product.rateChangesFrequently && <InkPill tone="amber">Rate changes often</InkPill>}
                            {product.weightMissing && <InkPill tone="amber">No weight</InkPill>}
                          </span>
                        </span>
                      </td>
                      <td className={cn(inkTable.td, 'text-ink-soft')}>{product.category}</td>
                      <td className={cn(inkTable.td, 'whitespace-nowrap')}>{priceText(product)}</td>
                      <td className={cn(inkTable.td, 'whitespace-nowrap')}>{stockCell(product)}</td>
                      <td className={inkTable.td}>{actions(product)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Phones: cards. */}
        <ul className="flex flex-col gap-3 md:hidden">
          {loading && products.length === 0 ? (
            <li className="py-10 text-center text-ink-muted">Loading products...</li>
          ) : products.length === 0 ? (
            <li className="py-10 text-center text-ink-muted">{filtered ? 'No products match these filters.' : 'No products yet.'}</li>
          ) : (
            products.map((product) => (
              <li key={product.id} className={cn('flex flex-col gap-3 rounded-card border border-line bg-surface p-4', loading && 'opacity-60')}>
                <div className="flex items-start gap-3">
                  <ProductThumb image={product.image} />
                  <div className="flex min-w-0 grow flex-col gap-0.5">
                    <Link href={`/admin/products/${product.id}`} className="font-display text-[17px] font-bold text-ink no-underline">
                      {product.name}
                    </Link>
                    <span className="text-[14px] text-ink-muted">{product.category}</span>
                  </div>
                  {(product.status === 'draft' || product.rateChangesFrequently || product.weightMissing) && (
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {product.status === 'draft' && <InkPill tone="stone">Hidden</InkPill>}
                      {product.rateChangesFrequently && <InkPill tone="amber">Rate changes often</InkPill>}
                      {product.weightMissing && <InkPill tone="amber">No weight</InkPill>}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-start justify-between gap-3 text-[15px]">
                  <span className="font-bold">{priceText(product)}</span>
                  {stockCell(product)}
                </div>
                {actions(product, true)}
              </li>
            ))
          )}
        </ul>

        <AdminPagination
          page={page}
          totalPages={pagination.totalPages}
          shown={products.length}
          total={pagination.totalCount}
          noun="products"
          disabled={loading}
          onPage={setPage}
        />
      </section>
    </AdminShell>
  );
}
