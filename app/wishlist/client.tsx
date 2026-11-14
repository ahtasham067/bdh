'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { inkButton, inkLink } from '@/components/ink/button';
import { HeartIcon } from '@/components/ink/icons';
import { Notice } from '@/components/ink/notice';
import { PageHead } from '@/components/ink/page-head';
import { InkPill } from '@/components/ink/pill';
import { InkProductCard, type InkProduct } from '@/components/ink/product-card';
import { ProductImage } from '@/components/ink/product-image';
import { ShellMessage, StoreShell } from '@/components/ink/store-shell';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import {
  availability,
  readWishlist,
  removeFromWishlist,
  restoreWishlistEntry,
  subscribeWishlist,
  variantSummary,
  WISHLIST_LIMIT,
  wishlistSnapshot,
  type WishlistEntry,
} from '@/lib/client/wishlist';

const LOAD_WISHLIST = { action: 'load your wishlist' };

const noWishlistOnServer = () => null;

const AVAILABILITY_TONE = { 'In stock': 'green', 'Some sizes out of stock': 'amber', 'Out of stock': 'stone' } as const;

const removeButton = inkButton({ tone: 'outline', size: 'card', className: 'w-full px-3 text-[13px] sm:text-[14px]' });

/** The products the API lists for some ids, and which ids it was asked about. */
interface Loaded {
  asked: Set<number>;
  products: Map<number, InkProduct>;
}

/** A saved product the shop no longer lists (deleted or hidden): its saved name and photo, and Remove. */
function GoneRow({ entry, index, onRemove }: { entry: WishlistEntry; index: number; onRemove: () => void }) {
  return (
    <article className="flex gap-3 rounded-[22px] bg-surface p-3 shadow-(--shadow-card) sm:gap-5">
      <ProductImage name={entry.name} image={entry.image} index={index} iconSize={40} className="size-24 shrink-0 rounded-[16px] opacity-60 sm:size-32" />
      <div className="flex min-w-0 grow flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
        <div className="flex min-w-0 grow flex-col gap-1">
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-[1.35] text-ink-soft sm:text-[16px]">{entry.name}</h3>
          <p className="text-[14px] text-ink-muted">No longer available</p>
        </div>
        <div className="sm:w-[200px] sm:shrink-0">
          <button type="button" onClick={onRemove} aria-label={`Remove ${entry.name} from wishlist`} className={removeButton}>
            Remove
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * The wishlist (DESIGN.md §7 "Wishlist page"): the saved products as the shop lists them now (price,
 * what they come in, whether they are in stock), each with Add to cart or the choice to make first,
 * and Remove. Saved products the shop no longer lists say so.
 */
export default function WishlistPage() {
  // The wishlist as stored, followed live: the hearts, the header and other tabs change it too.
  const snapshot = useSyncExternalStore(subscribeWishlist, wishlistSnapshot, noWishlistOnServer);
  const entries = useMemo<WishlistEntry[] | null>(() => (snapshot === null ? null : readWishlist()), [snapshot]);
  const [loaded, setLoaded] = useState<Loaded>({ asked: new Set(), products: new Map() });
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [removed, setRemoved] = useState<{ entry: WishlistEntry; index: number } | null>(null);

  // Saved products not asked about yet (just saved, or on the first visit). Removing one, or undoing
  // that, asks nothing new.
  const missing = useMemo(() => (entries ?? []).map((entry) => entry.productId).filter((id) => !loaded.asked.has(id)), [entries, loaded]);
  const missingKey = missing.join(',');

  useEffect(() => {
    if (!missingKey) return;
    const controller = new AbortController();
    const ids = missingKey.split(',').map(Number);
    fetch(`/api/products?ids=${missingKey}&include_sizes=true&perPage=${WISHLIST_LIMIT}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_WISHLIST));
        return response.json();
      })
      .then((data: { products?: InkProduct[] }) => {
        setLoaded((current) => {
          const products = new Map(current.products);
          for (const product of Array.isArray(data.products) ? data.products : []) products.set(product.id, product);
          return { asked: new Set([...current.asked, ...ids]), products };
        });
        setError('');
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(thrownErrorMessage(failure, LOAD_WISHLIST));
      });
    return () => controller.abort();
  }, [missingKey, attempt]);

  const remove = (productId: number) => {
    const result = removeFromWishlist(productId);
    if (result) setRemoved(result);
  };

  const undo = () => {
    if (!removed) return;
    restoreWishlistEntry(removed.entry, removed.index);
    setRemoved(null);
  };

  if (entries === null) {
    return (
      <StoreShell>
        <ShellMessage>Loading your wishlist...</ShellMessage>
      </StoreShell>
    );
  }

  const undoNotice = removed && (
    <Notice tone="info">
      Removed “{removed.entry.name}” from your wishlist.{' '}
      <button type="button" onClick={undo} className={inkLink}>
        Undo
      </button>
    </Notice>
  );

  return (
    <StoreShell>
      <PageHead
        title="Your wishlist"
        lead={entries.length > 0 ? `${entries.length} saved ${entries.length === 1 ? 'product' : 'products'}. Prices and stock are as they are now.` : undefined}
        back={{ href: '/products', label: 'Back to shopping' }}
      />

      <div className="ink-container flex flex-col gap-4 pb-20 pt-10">
        {undoNotice}
        {error && (
          <Notice tone="error">
            {error}{' '}
            <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
              Try again
            </button>
          </Notice>
        )}

        {entries.length === 0 ? (
          <div className="mx-auto flex max-w-[520px] flex-col items-center gap-4 rounded-panel bg-surface px-6 py-10 text-center shadow-(--shadow-card)">
            <span className="flex size-16 items-center justify-center rounded-[20px] bg-pastel-pink text-ink">
              <HeartIcon size={30} />
            </span>
            <h2 className="font-display text-[24px] font-black">Your wishlist is empty</h2>
            <p className="text-[17px] text-ink-soft">Tap the heart on any product to save it for later.</p>
            <Link href="/products" className={inkButton({ tone: 'solid', size: 'lg', className: 'mt-2' })}>
              Browse products
            </Link>
          </div>
        ) : (
          <ul aria-label="Saved products" className="flex flex-col gap-3">
            {entries.map((entry, index) => {
              const product = loaded.products.get(entry.productId);
              const asked = loaded.asked.has(entry.productId);
              return (
                <li key={entry.productId}>
                  {product ? (
                    <InkProductCard
                      {...product}
                      index={index}
                      layout="list"
                      details={<SavedDetails product={product} />}
                      secondaryAction={
                        <button type="button" onClick={() => remove(entry.productId)} aria-label={`Remove ${product.name} from wishlist`} className={removeButton}>
                          Remove
                        </button>
                      }
                    />
                  ) : asked ? (
                    <GoneRow entry={entry} index={index} onRemove={() => remove(entry.productId)} />
                  ) : (
                    <div aria-hidden="true" className="h-[122px] animate-pulse rounded-[22px] bg-surface sm:h-[154px]" />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </StoreShell>
  );
}

/** What a saved product comes in, and whether it can be bought now. */
function SavedDetails({ product }: { product: InkProduct }) {
  const summary = variantSummary(product);
  const status = availability(product);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1">
      <InkPill tone={AVAILABILITY_TONE[status]}>{status}</InkPill>
      {summary && <span className="text-[13px] text-ink-muted">{summary}</span>}
    </div>
  );
}
