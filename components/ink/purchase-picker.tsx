'use client';

import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { inkButton, inkLink } from '@/components/ink/button';
import { CartIcon, CheckIcon } from '@/components/ink/icons';
import { Notice } from '@/components/ink/notice';
import { InkPill } from '@/components/ink/pill';
import { QuantityStepper } from '@/components/ink/quantity-stepper';
import { SizeOption } from '@/components/ink/size-option';
import { addToCart, cartSnapshot, isSameLine, readCart, subscribeCart, type CartItem, type CartLine } from '@/lib/client/cart';
import { addToCartParams, trackPixel } from '@/lib/client/meta-pixel';
import {
  cartItemFor,
  listingPrice,
  listingUnitText,
  missingChoiceMessage,
  type Offer,
  offerName,
  offersOf,
  piecesInCart,
  type ProductJson,
  type RequiredChoice,
  startingChoice,
  stockLimitMessage,
  stockText,
  type Unit,
  unitName,
  unitsAvailable,
  type Variant,
  variantsOf,
} from '@/lib/client/purchase';
import { formatCurrency } from '@/lib/currency';
import { lineTotal, sumMoney } from '@/lib/money';
import { cn } from '@/lib/utils';

export const COLOR_DISCLAIMER =
  'Please note: Product colors may vary slightly from the images due to lighting, photography, and screen display conditions. In some cases, a color may also be unavailable and an alternative color may be provided, subject to availability.';

/** What the customer has chosen, for the parts of the page around the picker (WhatsApp order, etc.). */
export interface PurchaseSelection {
  variant: Variant | undefined;
  offer: Offer | undefined;
  color: string | null;
  quantity: number;
  /** "Small, pack of 10, Blue" */
  summary: string;
}

/** A cart other than the shop's (the admin's manual order): its lines, and how to add to it. */
export interface PickerCart {
  lines: CartLine[];
  add: (item: CartItem, quantity: number) => void;
}

interface PurchasePickerProps {
  product: ProductJson;
  /** Instead of the shop's cart in this browser. */
  cart?: PickerCart;
  /** The product page shows a large price and the disclaimer; the dialog is compact. */
  layout?: 'page' | 'dialog';
  /** Called after the item went into the cart (the dialog closes). */
  onAdded?: () => void;
  /** A color already picked (on the product card), used when it is still one of the product's. */
  initialColor?: string | null;
  /** Rendered under the Add to cart row, with the current choice. */
  children?: (selection: PurchaseSelection) => ReactNode;
}

const noCartOnServer = () => '';

const swatch =
  'flex min-h-11 items-center gap-2.5 rounded-full border-[1.5px] border-line-strong bg-surface py-1.5 pl-1.5 pr-4 text-[15px] font-bold text-ink transition-colors outline-brand-strong hover:bg-paper-hover focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-on-brand aria-pressed:hover:bg-brand-hover';

/** Where a message goes: by the first choice still to make, or by Add to cart. */
type MessageAt = RequiredChoice | 'add';

/** A message, and the choices it asks for (whose headings it marks). */
interface Message {
  text: string;
  at: MessageAt;
  missing?: RequiredChoice[];
}

/** After a change that doesn't make a missing choice, the message about it stays (others go). */
const keepChoiceMessage = (current: Message | null) => (current?.missing ? current : null);

/**
 * The size / single piece or pack / color / quantity choice of a product, with its stock (counting
 * what the cart already holds) and Add to cart: the product page and the quick-add dialog both use
 * it. The customer makes every real choice (`startingChoice`): until a size is chosen the price
 * reads "From", and Add to cart adds nothing until the size and color are chosen, saying which are
 * missing by the first of them.
 */
export function PurchasePicker({ product, layout = 'page', cart, onAdded, initialColor, children }: PurchasePickerProps) {
  const variants = useMemo(() => variantsOf(product), [product]);
  const colors = product.colors ?? [];
  // The size chosen (its id, null for a product without sizes); null until the customer picks one.
  const [chosen, setChosen] = useState<{ sizeId: number | null } | null>(() => {
    const { variant } = startingChoice(product);
    return variant ? { sizeId: variant.sizeId } : null;
  });
  const variant = chosen ? variants.find((candidate) => candidate.sizeId === chosen.sizeId) : undefined;
  // 'single', or the variant's second way to buy ('pack' or 'bulk').
  const [unit, setUnit] = useState<Unit>(() => {
    const start = startingChoice(product).variant;
    return start && start.single === null ? (start.pack?.unit ?? 'pack') : 'single';
  });
  const offerFor = (next: Variant, wanted: Unit) => (wanted === 'single' ? next.single : next.pack);
  const offer = variant ? (offerFor(variant, unit) ?? offersOf(variant)[0]) : undefined;
  const [color, setColor] = useState<string | null>(() =>
    initialColor && colors.some((option) => option.name === initialColor) ? initialColor : startingChoice(product).color,
  );
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState<Message | null>(null);
  const [added, setAdded] = useState(false);
  // The dialog closes once the item is in: a second click before it has gone adds nothing more.
  const closing = useRef(false);
  const idPrefix = useId();

  // The cart, to count the pieces of this variant it already takes.
  const snapshot = useSyncExternalStore(subscribeCart, cartSnapshot, noCartOnServer);
  const shopLines = useMemo(() => (snapshot ? readCart() : []), [snapshot]);
  const lines = cart ? cart.lines : shopLines;
  const inCartPieces = variant ? piecesInCart(lines, product.id, variant.sizeId) : 0;
  const available = variant && offer ? unitsAvailable(variant, offer, inCartPieces) : 0;
  // A color is needed only when there are several to choose from (a lone one is chosen to start with).
  const colorMissing = colors.length > 1 && !color;
  const item = variant && offer && !colorMissing ? cartItemFor(product, variant, offer, color) : null;
  const inCart = item ? (lines.find((line) => isSameLine(line, item))?.quantity ?? 0) : 0;
  // Bulk lines hold at least the bulk minimum: the first add brings the line up to it.
  const minToAdd = offer?.unit === 'bulk' ? Math.max(1, offer.minQuantity - inCart) : 1;

  // The quantity starts at what can be added first, and never goes past what can still be added.
  useEffect(() => {
    if (quantity < minToAdd) setQuantity(minToAdd);
    else if (available >= minToAdd && quantity > available) setQuantity(Math.max(minToAdd, available));
  }, [available, quantity, minToAdd]);

  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(false), 2000);
    return () => window.clearTimeout(timer);
  }, [added]);

  // A choice made: the message asks only for what is still missing.
  const settle = (choice: RequiredChoice) =>
    setMessage((current) => {
      const rest = current?.missing?.filter((entry) => entry !== choice) ?? [];
      return rest.length > 0 ? { text: missingChoiceMessage(rest), at: rest[0], missing: rest } : null;
    });

  const chooseSize = (next: Variant) => {
    setChosen({ sizeId: next.sizeId });
    // Keep the unit when the size sells it; a quantity of one unit isn't one of another.
    const kept = offerFor(next, unit);
    if (!kept) setUnit(next.single ? 'single' : (next.pack?.unit ?? 'pack'));
    setQuantity((kept ?? next.single ?? next.pack)?.minQuantity ?? 1);
    settle('size');
  };

  const chooseUnit = (next: Unit) => {
    if (next !== unit) setQuantity((variant && offerFor(variant, next)?.minQuantity) || 1);
    setUnit(next);
    setMessage(keepChoiceMessage);
  };

  const handleAdd = () => {
    if (closing.current) return;
    setMessage(null);
    if (variants.length === 0) {
      setMessage({ text: 'This product is not available right now.', at: 'add' });
      return;
    }
    const missing: RequiredChoice[] = [];
    if (!variant) missing.push('size');
    if (colorMissing) missing.push('color');
    if (missing.length > 0) {
      setMessage({ text: missingChoiceMessage(missing), at: missing[0], missing });
      return;
    }
    if (!variant || !offer || !item) return;
    if (quantity > available || quantity < minToAdd) {
      setMessage({ text: stockLimitMessage(variant, offer, inCartPieces), at: 'add' });
      return;
    }
    if (cart) cart.add(item, quantity);
    else {
      addToCart(item, quantity);
      // Meta's AddToCart: the shop's cart only, not the admin's manual order.
      trackPixel('AddToCart', addToCartParams(item, quantity));
    }
    setQuantity(1);
    setAdded(true);
    if (onAdded) {
      closing.current = true;
      onAdded();
    }
  };

  const increase = () => {
    if (!variant || !offer) return;
    if (quantity + 1 > available) {
      setMessage({ text: stockLimitMessage(variant, offer, inCartPieces), at: 'add' });
      return;
    }
    setMessage(keepChoiceMessage);
    setQuantity(quantity + 1);
  };

  const page = layout === 'page';
  const stock = variant && offer ? stockText(variant, offer) : 'Out of stock';
  const canAdd = available >= minToAdd;
  const summary = [variant?.sizeName, offer?.unit === 'pack' ? `pack of ${offer.pieces}` : offer?.unit === 'bulk' ? 'bulk' : null, color]
    .filter(Boolean)
    .join(', ');
  const sized = variants.length > 0 && variants[0].sizeId !== null;
  // Before a size is chosen: the cheapest way in, as on the product card.
  const from = listingPrice(product);
  const note = (at: MessageAt) =>
    message?.at === at && (
      <Notice tone="error">
        <span id={`${idPrefix}-${at}-message`}>{message.text}</span>
      </Notice>
    );
  // A choice still to make: its heading in red, and its group described by the message.
  const asked = (choice: RequiredChoice) => message?.missing?.includes(choice) ?? false;
  const describedBy = (choice: RequiredChoice) => (message && asked(choice) ? `${idPrefix}-${message.at}-message` : undefined);
  const disclaimer = product.colorDisclaimer === true && colors.length > 0;

  return (
    <div className={cn('flex flex-col', page ? 'gap-7' : 'gap-5')}>
      {!offer && variants.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-2">
          {from.from && <span className="text-[16px] text-ink-muted">From</span>}
          <span className={cn('font-display font-bold leading-none text-ink', page ? 'text-[32px]' : 'text-[24px]')}>{formatCurrency(from.price)}</span>
          {(from.packOf || from.bulkMin) && <span className="text-[16px] text-ink-muted">{listingUnitText(from).trim()}</span>}
        </div>
      )}
      {offer && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
            <span
              className={cn('font-display font-bold leading-none', page ? 'text-[32px]' : 'text-[24px]', offer.hasDiscount ? 'text-brand-strong' : 'text-ink')}
            >
              {formatCurrency(offer.price)}
            </span>
            {offer.hasDiscount && <s className={cn('text-ink-muted', page ? 'text-[19px]' : 'text-[16px]')}>{formatCurrency(offer.originalPrice)}</s>}
            {offer.hasDiscount && (
              <InkPill tone="highlight" className="self-center">
                Save {formatCurrency(sumMoney([offer.originalPrice, -offer.price]))}
              </InkPill>
            )}
          </div>
          {(offer.unit !== 'single' || variant?.pack) && (
            <p className="text-[15px] text-ink-muted">
              {offer.unit === 'pack'
                ? `Pack of ${offer.pieces} pieces · ${formatCurrency(offer.price / offer.pieces)} per piece`
                : offer.unit === 'bulk'
                  ? `Bulk price per piece, for ${offer.minQuantity} pieces or more`
                  : 'Per piece'}
            </p>
          )}
        </div>
      )}

      {sized && (
        <div className="flex flex-col gap-3">
          <h2 className={cn('text-[16px] font-bold', asked('size') && 'text-sale')}>
            Choose a size{variant?.sizeName && <span className="font-normal text-ink-soft">: {variant.sizeName}</span>}
          </h2>
          <div role="group" aria-label="Sizes" aria-describedby={describedBy('size')} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {variants.map((option) => {
              const shown = option.single ?? option.pack!;
              const buyable = offersOf(option).some((entry) => unitsAvailable(option, entry, 0) > 0);
              return (
                <SizeOption
                  key={option.sizeId}
                  name={option.sizeName ?? ''}
                  price={shown.price}
                  originalPrice={shown.originalPrice}
                  hasDiscount={shown.hasDiscount}
                  inStock={buyable}
                  selected={option.sizeId === variant?.sizeId}
                  onSelect={() => chooseSize(option)}
                >
                  {shown.unit !== 'single' && <span>{offerName(shown)}</span>}
                  {option.tracked && buyable && (
                    <span>
                      {option.stock} {option.stock === 1 ? 'piece' : 'pieces'} in stock
                    </span>
                  )}
                  {option.single && option.pack && (
                    <span>Single or {option.pack.unit === 'bulk' ? `bulk (${option.pack.minQuantity}+)` : `pack of ${option.pack.pieces}`}</span>
                  )}
                </SizeOption>
              );
            })}
          </div>
          {note('size')}
        </div>
      )}

      {variant?.single && variant.pack && (
        <div className="flex flex-col gap-3">
          <h2 className="text-[16px] font-bold">Buy as</h2>
          <div role="group" aria-label="Buy as" className="grid grid-cols-2 gap-3 sm:max-w-[440px]">
            {offersOf(variant).map((entry) => (
              <SizeOption
                key={entry.unit}
                name={offerName(entry)}
                code={entry.unit === 'pack' ? `${entry.pieces} pieces` : entry.unit === 'bulk' ? `${entry.minQuantity}+ pieces` : '1 piece'}
                price={entry.price}
                originalPrice={entry.originalPrice}
                hasDiscount={entry.hasDiscount}
                inStock={unitsAvailable(variant, entry, 0) >= entry.minQuantity}
                selected={offer?.unit === entry.unit}
                onSelect={() => chooseUnit(entry.unit)}
              >
                {entry.unit === 'pack' && <span>{formatCurrency(entry.price / entry.pieces)} per piece</span>}
                {entry.unit === 'bulk' && <span>per piece</span>}
              </SizeOption>
            ))}
          </div>
        </div>
      )}

      {colors.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className={cn('text-[16px] font-bold', asked('color') && 'text-sale')}>
            Color{color ? <span className="font-normal text-ink-soft">: {color}</span> : <span className="font-normal text-ink-soft"> (choose one)</span>}
          </h2>
          <div role="group" aria-label="Colors" aria-describedby={describedBy('color')} className="flex flex-wrap gap-2.5">
            {colors.map((option) => (
              <button
                key={option.name}
                type="button"
                aria-pressed={color === option.name}
                onClick={() => {
                  setColor(option.name);
                  settle('color');
                }}
                className={swatch}
              >
                <span
                  aria-hidden="true"
                  className="size-8 shrink-0 rounded-full border border-black/15 shadow-[inset_0_0_0_2px_rgba(255,255,255,0.6)]"
                  style={{ backgroundColor: option.hex }}
                />
                {option.name}
              </button>
            ))}
          </div>
          {note('color')}
          {!page && disclaimer && <p className="text-[13px] leading-[1.5] text-ink-muted">{COLOR_DISCLAIMER}</p>}
        </div>
      )}

      {page && disclaimer && <Notice tone="info">{COLOR_DISCLAIMER}</Notice>}

      {/* In the dialog the Add row stays in view at the bottom while the options scroll. */}
      <div
        className={cn(
          'flex flex-col gap-3',
          !page && 'sticky bottom-0 z-10 -mx-5 border-t border-line bg-surface px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-4 sm:-mx-6 sm:px-6',
        )}
      >
        <div className="flex min-h-[26px] flex-wrap items-center gap-2">
          {!variant ? (
            <span className="text-[15px] text-ink-muted">{variants.length > 0 ? 'Choose a size to see its stock' : 'Not available right now'}</span>
          ) : stock ? (
            <InkPill tone={canAdd || inCartPieces > 0 ? 'green' : 'rose'}>{stock}</InkPill>
          ) : (
            <InkPill tone="green">Available</InkPill>
          )}
          {inCart > 0 && (
            <span className="text-[15px] text-ink-soft">
              {inCart} {unitName(offer?.unit ?? 'single', inCart)} {cart ? 'in this order' : 'in your cart'}
              {!cart && (
                <>
                  {' '}
                  ·{' '}
                  <Link href="/cart" className={inkLink}>
                    View cart
                  </Link>
                </>
              )}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <QuantityStepper
            value={quantity}
            onDecrease={() => {
              setMessage(keepChoiceMessage);
              setQuantity(Math.max(minToAdd, quantity - 1));
            }}
            onIncrease={increase}
            decreaseLabel={offer?.unit === 'pack' ? 'One pack less' : 'One less'}
            increaseLabel={offer?.unit === 'pack' ? 'One pack more' : 'One more'}
            canDecrease={Boolean(variant) && quantity > minToAdd}
            canIncrease={Boolean(variant) && canAdd}
          />
          <button
            type="button"
            onClick={handleAdd}
            // Until a size is chosen it stays enabled, to say which choice is missing.
            disabled={variant ? !canAdd : variants.length === 0}
            className={inkButton({ tone: 'solid', size: page ? 'xl' : 'md', className: 'min-w-0 grow' })}
          >
            {added ? <CheckIcon size={20} /> : <CartIcon size={20} />}
            {added ? 'Added to cart' : !variant || canAdd ? 'Add to cart' : inCartPieces > 0 ? 'All in your cart' : 'Out of stock'}
          </button>
        </div>

        {offer && (
          <p className="text-[15px] text-ink-soft">
            {quantity} {unitName(offer.unit, quantity)}
            {offer.unit === 'pack' && ` = ${quantity * offer.pieces} pieces`} · {formatCurrency(lineTotal(offer.price, quantity))}
          </p>
        )}
        {!canAdd && variant && offer && variant.tracked && <p className="text-[15px] text-ink-soft">{stockLimitMessage(variant, offer, inCartPieces)}</p>}
        {note('add')}
      </div>

      {children?.({ variant, offer, color, quantity, summary })}
    </div>
  );
}
