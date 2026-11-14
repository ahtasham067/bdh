'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { inkButton, inkLink } from '@/components/ink/button';
import { CloseIcon } from '@/components/ink/icons';
import { Notice } from '@/components/ink/notice';
import type { InkProduct } from '@/components/ink/product-card';
import { ProductImage } from '@/components/ink/product-image';
import { PurchasePicker, type PickerCart } from '@/components/ink/purchase-picker';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';
import { offersOf, variantsOf, type ProductJson } from '@/lib/client/purchase';
import { cn } from '@/lib/utils';

const LOAD_OPTIONS = { action: 'load the options of this product' };

interface InkOptionsDialogProps {
  product: InkProduct;
  /** The product card's grid position, so the thumbnail gets the same tint as the card. */
  index?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Instead of the shop's cart (the admin's manual order). */
  cart?: PickerCart;
  /** Called once the item is in the cart, as the dialog closes. */
  onAdded?: () => void;
  /** The color picked on the card: the picker starts with it. */
  color?: string | null;
}

/** "Choose a size and color", from what the product offers (a color picked on the card is made). */
function choicesText(product: ProductJson, color?: string | null): string {
  const variants = variantsOf(product);
  const colorPicked = Boolean(color && product.colors?.some((option) => option.name === color));
  const choices = [
    (product.hasSizes && !product.sizes) || variants.length > 1 ? 'a size' : null,
    (product.colors?.length ?? 0) > 1 && !colorPicked ? 'a color' : null,
    variants.some((variant) => offersOf(variant).length > 1) ? 'single piece or pack' : null,
  ].filter((choice): choice is string => choice !== null);
  if (choices.length === 0) return 'Choose the quantity';
  return `Choose ${choices.length > 1 ? `${choices.slice(0, -1).join(', ')} and ${choices[choices.length - 1]}` : choices[0]}`;
}

/** Whether a listed product already carries everything the picker needs (its sizes, when it has some). */
const complete = (product: ProductJson) => !product.hasSizes || Array.isArray(product.sizes);

/**
 * The quick-add dialog of a product card whose product needs a choice (a size, a color, single
 * piece or pack): the product page's picker, titled with the product's name. It opens on the
 * listed product and refreshes it (stock changes) from the API; a centered panel from 640px, a
 * bottom sheet below.
 */
export function InkOptionsDialog({ product, index = 0, open, onOpenChange, cart, onAdded, color }: InkOptionsDialogProps) {
  const [loaded, setLoaded] = useState<ProductJson | null>(() => (complete(product) ? product : null));
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const listedComplete = complete(product);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoadError('');
    fetch(`/api/products/${product.id}?include_sizes=true`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, LOAD_OPTIONS));
        return response.json();
      })
      .then((data: ProductJson) => setLoaded(data))
      .catch((error) => {
        // Listed data is enough to choose from; the error matters only when there is nothing to show.
        if (!controller.signal.aborted && !listedComplete) setLoadError(thrownErrorMessage(error, LOAD_OPTIONS));
      });
    return () => controller.abort();
  }, [open, product.id, listedComplete, attempt]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          'flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[520px]',
          // Phones: a sheet along the bottom edge.
          'max-sm:bottom-0 max-sm:left-0 max-sm:top-auto max-sm:max-h-[90dvh] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0',
        )}
      >
        <div className="flex items-start gap-4 px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
          <ProductImage
            name={product.name}
            category={product.category}
            image={product.image ?? undefined}
            index={index}
            iconSize={34}
            className="size-16 shrink-0 rounded-[8px]"
          />
          <div className="flex min-w-0 grow flex-col gap-1 pt-1">
            <DialogTitle className="line-clamp-2 font-display text-[18px] font-semibold leading-[1.25]">{product.name}</DialogTitle>
            <DialogDescription className="text-[15px] text-ink-soft">{choicesText(loaded ?? product, color)}</DialogDescription>
          </div>
          <DialogClose aria-label="Close" className={inkButton({ tone: 'control', size: 'md', className: 'w-[46px] px-0' })}>
            <CloseIcon size={22} />
          </DialogClose>
        </div>

        {/* The picker's Add row is sticky at the bottom and brings its own bottom padding. */}
        <div className={cn('min-h-0 grow overflow-y-auto border-t border-line px-5 pt-5 sm:px-6', !loaded && 'pb-[max(20px,env(safe-area-inset-bottom))]')}>
          {loadError ? (
            <Notice tone="error">
              {loadError}{' '}
              <button type="button" onClick={() => setAttempt((count) => count + 1)} className={inkLink}>
                Try again
              </button>
            </Notice>
          ) : !loaded ? (
            <p className="py-6 text-center text-[16px] text-ink-muted">Loading options...</p>
          ) : (
            <PurchasePicker
              product={loaded}
              layout="dialog"
              cart={cart}
              initialColor={color}
              onAdded={() => {
                onOpenChange(false);
                onAdded?.();
              }}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
