'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { inkButton } from '@/components/ink/button';
import { HeartIcon } from '@/components/ink/icons';
import { inWishlist, readWishlist, subscribeWishlist, toggleWishlist, WISHLIST_FULL_MESSAGE, wishlistSnapshot, type WishlistProduct } from '@/lib/client/wishlist';
import { cn } from '@/lib/utils';

const noWishlistOnServer = () => '';

interface WishlistButtonProps {
  product: WishlistProduct;
  /**
   * `icon`: a heart in a circle over a card's photo (a toggle, `aria-pressed`); `labelled`: an
   * outline button saying what it does (the product page).
   */
  look?: 'icon' | 'labelled';
  /** For the frame (the icon's position over the photo). */
  className?: string;
}

/** Whether a product is in the wishlist, followed live (other cards, the header, other tabs). */
export function useWishlisted(productId: number): boolean {
  const snapshot = useSyncExternalStore(subscribeWishlist, wishlistSnapshot, noWishlistOnServer);
  return useMemo(() => (snapshot ? inWishlist(readWishlist(), productId) : false), [snapshot, productId]);
}

/**
 * The heart that saves a product to the wishlist, or takes it off (DESIGN.md §7 "Product card",
 * "Wishlist"). Saved, the heart is filled `sale`. Each change is read out; a full wishlist says so.
 */
export function WishlistButton({ product, look = 'icon', className }: WishlistButtonProps) {
  const saved = useWishlisted(product.id);
  const [announcement, setAnnouncement] = useState('');
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (!full) return;
    const timer = window.setTimeout(() => setFull(false), 4000);
    return () => window.clearTimeout(timer);
  }, [full]);

  const toggle = () => {
    const result = toggleWishlist(product);
    setFull(result === 'full');
    setAnnouncement(result === 'added' ? `${product.name} saved to your wishlist` : result === 'removed' ? `${product.name} removed from your wishlist` : '');
  };

  const heart = (size: number) => (
    <HeartIcon size={size} strokeWidth={2} fill={saved ? 'currentColor' : 'none'} className={cn('transition-colors', saved ? 'text-sale' : 'text-ink-soft group-hover:text-sale')} />
  );

  return (
    <span className={cn('relative', look === 'labelled' && 'flex flex-col gap-2', className)}>
      {look === 'icon' ? (
        <button
          type="button"
          onClick={toggle}
          aria-pressed={saved}
          aria-label={`Save ${product.name} to wishlist`}
          title={saved ? 'Remove from wishlist' : 'Save to wishlist'}
          className="group grid size-11 place-items-center rounded-full outline-brand-strong focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          {/* A soft pink circle on the pastel skin. */}
          <span className="grid size-9 place-items-center rounded-full border border-line bg-surface pastel:border-transparent pastel:bg-pastel-pink-soft">{heart(18)}</span>
        </button>
      ) : (
        <button type="button" onClick={toggle} className={inkButton({ tone: 'outline', size: 'md', className: 'group self-start' })}>
          {heart(20)}
          {saved ? 'Remove from wishlist' : 'Add to wishlist'}
        </button>
      )}
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
      {full && (
        <span
          role="alert"
          className={cn(
            'text-[13px] font-bold text-sale',
            look === 'icon' && 'absolute right-1 top-12 z-10 w-44 rounded-[6px] border border-line bg-surface px-2.5 py-2 text-[12px] leading-snug',
          )}
        >
          {WISHLIST_FULL_MESSAGE}
        </span>
      )}
    </span>
  );
}
