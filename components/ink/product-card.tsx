'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { inkButton } from '@/components/ink/button';
import { ColorSwatches } from '@/components/ink/color-swatches';
import { CartIcon, CheckIcon } from '@/components/ink/icons';
import { InkOptionsDialog } from '@/components/ink/options-dialog';
import { ProductImage } from '@/components/ink/product-image';
import { QuantityStepper } from '@/components/ink/quantity-stepper';
import { WishlistButton } from '@/components/ink/wishlist-button';
import { addToCart, cartSnapshot, isSameLine, readCart, setLineQuantity, subscribeCart } from '@/lib/client/cart';
import { addToCartParams, trackPixel } from '@/lib/client/meta-pixel';
import {
  cartItemFor,
  choiceLabel,
  colorOnlyChoice,
  defaultColor,
  listingPrice,
  listingUnitText,
  needsChoice,
  offersOf,
  piecesInCart,
  type ProductJson,
  stockLimitMessage,
  unitName,
  unitsAvailable,
  variantsOf,
} from '@/lib/client/purchase';
import { formatCurrency } from '@/lib/currency';
import { descriptionSummary } from '@/lib/description';
import { brandPath } from '@/lib/brands';
import type { ProductView } from '@/lib/product-view';
import { cn } from '@/lib/utils';

// Decimal fields arrive as strings ("150.0", the API contract); formatCurrency and Number() take both.
type Decimal = number | string;

/** A product as the product API lists it; `sizes` only with `include_sizes=true`. */
export interface InkProduct extends ProductJson {
  discountedPrice?: Decimal | null;
  discountPercentage?: Decimal;
  savingsAmount?: Decimal;
  category?: string;
  description?: string | null;
  priceRange?: string | null;
  /** Shown in the home page's featured rail. */
  featured?: boolean;
  /** Its brand (added after the port; only an active brand reaches customers), linked to its page. */
  brand?: { id: number; name: string; slug: string } | null;
}

interface InkProductCardProps extends InkProduct {
  /** Position in the grid, to vary the tint of products whose kind can't be told from their name. */
  index?: number;
  /** A card in a grid (the default), or a row in a list (lib/product-view.ts). */
  layout?: ProductView;
  /** Under the price (the wishlist page: what the product comes in, whether it is in stock). */
  details?: ReactNode;
  /** Under the action (the wishlist page's Remove). */
  secondaryAction?: ReactNode;
}

/** The grid of product cards on the home and product list pages (DESIGN.md §9 "Products"). */
export const productGrid = 'grid grid-cols-2 gap-2.5 sm:gap-3.5 md:grid-cols-3 xl:grid-cols-4';

/** The container of a product list shown as cards or as rows. */
export const productListing = (view: ProductView) => (view === 'list' ? 'flex flex-col gap-3' : productGrid);

const noCartOnServer = () => '';

/**
 * Emerald & Mint product card (DESIGN.md §7 "Product card"). A product bought one way has Add to
 * cart: it goes straight into the cart, and the button becomes a quantity stepper on its cart line.
 * A product with a size, color or single piece / pack to choose says so ("Choose size", "Choose
 * color", "Choose options") and opens the quick-add dialog, where nothing is added until the choice
 * is made. Several colors show as swatches to pick from: once one is picked, a product whose only
 * choice is its color goes straight into the cart in it, and the dialog of any other starts with it.
 */
export function InkProductCard({ index = 0, layout = 'grid', details, secondaryAction, ...product }: InkProductCardProps) {
  const { id, name, slug, category, description, image, brand } = product;
  // The category, and the brand linked to its page (when the product has one).
  const brandLink = brand ? (
    <Link
      href={brandPath(brand.slug)}
      className="relative z-[1] shrink-0 truncate font-bold text-ink-soft no-underline underline-offset-2 transition-colors hover:text-brand-strong hover:underline"
    >
      {brand.name}
    </Link>
  ) : null;
  const choice = needsChoice(product);
  const [variant] = variantsOf(product);
  const offer = variant ? offersOf(variant)[0] : undefined;
  const colors = product.colors ?? [];
  // The color picked on the card (several colors only), while the product still has it.
  const [picked, setPicked] = useState<string | null>(null);
  const color = picked && colors.some((option) => option.name === picked) ? picked : null;
  // The cart line the card adds to: a product bought one way (in its lone color, if any), or one
  // whose only choice is its color, once that is picked.
  const direct = !choice || (color !== null && colorOnlyChoice(product));
  const item = direct && variant && offer ? cartItemFor(product, variant, offer, choice ? color : defaultColor(product)) : null;
  const display = listingPrice(product);
  // The description on one line, without bullet signs.
  const summary = descriptionSummary(description);

  const snapshot = useSyncExternalStore(subscribeCart, cartSnapshot, noCartOnServer);
  const lines = useMemo(() => (snapshot ? readCart() : []), [snapshot]);
  const inCartUnits = lines.filter((line) => Number(line.product_id ?? line.id) === id).reduce((sum, line) => sum + line.quantity, 0);
  const lineUnits = item ? (lines.find((line) => isSameLine(line, item))?.quantity ?? 0) : 0;
  const inCartPieces = item && variant ? piecesInCart(lines, id, variant.sizeId) : 0;
  const available = item && variant && offer ? unitsAvailable(variant, offer, inCartPieces) : 0;

  const [message, setMessage] = useState('');
  const [choosing, setChoosing] = useState(false);
  // Just added from the quick-add dialog: the button says so for a moment.
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    if (!justAdded) return;
    const timer = window.setTimeout(() => setJustAdded(false), 2000);
    return () => window.clearTimeout(timer);
  }, [justAdded]);

  const href = `/products/${slug || id}`;
  const soldOut = product.inStock === false || (!choice && available === 0 && lineUnits === 0);
  const onSale = display.originalPrice !== null && display.originalPrice > display.price;

  const addOne = () => {
    if (!item || !variant || !offer) return;
    if (available < 1) {
      setMessage(stockLimitMessage(variant, offer, inCartPieces));
      return;
    }
    setMessage('');
    addToCart(item, 1);
    trackPixel('AddToCart', addToCartParams(item, 1));
  };

  const removeOne = () => {
    if (!item) return;
    setMessage('');
    setLineQuantity(item, lineUnits - 1);
  };

  // Without a line to add to, the button opens the quick-add dialog.
  const opensDialog = choice && !item;
  const chooseLabel = opensDialog ? choiceLabel(product, { colorChosen: color !== null }) : null;

  const percentOff = onSale ? Math.round((1 - display.price / display.originalPrice!) * 100) : 0;
  const savings = onSale ? formatCurrency(display.originalPrice! - display.price) : '';

  const price = (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      {display.from && <span className="text-[13px] text-ink-muted">From</span>}
      <span
        className={cn(
          'font-display text-[18px] font-bold leading-tight sm:text-[20px] pastel:font-black pastel:sm:text-[22px]',
          onSale ? 'text-brand-strong' : 'text-ink',
        )}
      >
        {formatCurrency(display.price)}
      </span>
      {onSale && <s className="text-[13px] text-ink-muted">{formatCurrency(display.originalPrice!)}</s>}
      {(display.packOf || display.bulkMin) && <span className="text-[13px] text-ink-muted">{listingUnitText(display).trim()}</span>}
      {onSale && <span className="w-full text-[12px] font-bold text-brand-strong">Save {savings}</span>}
    </div>
  );

  // A card on the pastel skin from 1280px: the button sits beside the price, as wide as its words.
  const besidePrice = layout === 'grid' && 'pastel:xl:w-auto pastel:xl:shrink-0';
  const action =
    item && offer && lineUnits > 0 ? (
      <QuantityStepper
        value={lineUnits}
        label={`${lineUnits} ${offer.unit === 'pack' ? `${unitName('pack', lineUnits)} ` : ''}in cart`}
        onDecrease={removeOne}
        onIncrease={addOne}
        decreaseLabel={`One less ${name}`}
        increaseLabel={`One more ${name}`}
        className={cn('w-full justify-between text-[13px] sm:text-[14px]', besidePrice)}
      />
    ) : (
      <button
        type="button"
        onClick={opensDialog ? () => setChoosing(true) : addOne}
        disabled={soldOut}
        aria-label={
          soldOut
            ? `Out of stock: ${name}`
            : chooseLabel
              ? `${chooseLabel} for ${name}`
              : choice && color
                ? `Add ${name} in ${color} to cart`
                : `Add ${name} to cart`
        }
        aria-haspopup={opensDialog ? 'dialog' : undefined}
        className={inkButton({
          tone: 'solid',
          size: 'card',
          className: cn(
            'w-full gap-2 px-2 text-[13px] sm:text-[14px] disabled:bg-paper disabled:text-ink-muted disabled:opacity-100 pastel:font-black',
            besidePrice && [besidePrice, 'pastel:xl:px-4'],
          ),
        })}
      >
        {soldOut ? (
          'Out of stock'
        ) : justAdded ? (
          <>
            <CheckIcon size={17} strokeWidth={2} />
            Added to cart
          </>
        ) : chooseLabel ? (
          chooseLabel
        ) : (
          <>
            <CartIcon size={17} strokeWidth={2} />
            Add to cart
          </>
        )}
      </button>
    );

  const alert = message && (
    <p role="alert" className="text-[13px] font-bold text-sale">
      {message}
    </p>
  );

  const dialog = choice && choosing && (
    <InkOptionsDialog product={product} index={index} open={choosing} onOpenChange={setChoosing} onAdded={() => setJustAdded(true)} color={color} />
  );

  const swatches = colors.length > 1 && (
    <ColorSwatches
      name={name}
      colors={colors}
      value={color}
      onChange={(next) => {
        setPicked(next);
        setMessage('');
      }}
      onMore={() => setChoosing(true)}
      disabled={soldOut}
    />
  );
  // Read out once the dialog has closed and the item is in the cart. (The article is `relative` so this
  // stays inside it: a card scrolled out of a carousel must not widen the page.)
  const announcement = (
    <span className="sr-only" aria-live="polite">
      {justAdded ? `${name} added to your cart` : ''}
    </span>
  );

  // Over the photo's top-right corner, above the out-of-stock veil: a sold-out product can be saved too.
  const heart = <WishlistButton product={{ id, name, slug, image }} />;

  const percentTag = onSale && (
    <span className="absolute left-2 top-2 rounded-[5px] bg-highlight px-[7px] py-[3px] text-[12px] font-bold text-on-highlight pastel:rounded-full pastel:px-2.5">
      -{percentOff}%
    </span>
  );
  const inCartTag = !soldOut && choice && inCartUnits > 0 && (
    <span className="absolute bottom-2 left-2 rounded-full bg-brand px-2.5 py-[3px] text-[12px] font-bold text-on-brand">{inCartUnits} in cart</span>
  );
  const soldOutVeil = soldOut && (
    <span className="absolute inset-0 grid place-items-center bg-well/60">
      <span className="rounded-[6px] bg-ink px-2.5 py-[5px] text-[12px] font-bold text-surface pastel:rounded-full">Out of stock</span>
    </span>
  );

  if (layout === 'list') {
    // A row: the photo, then name and price, then the action (under the price on phones).
    return (
      <article
        data-layout="list"
        className="relative flex gap-3 overflow-hidden rounded-[10px] border border-line bg-surface p-3 shadow-(--shadow-card) sm:gap-5 pastel:rounded-[22px] pastel:border-transparent"
      >
        <div className="relative shrink-0 self-start">
          <Link href={href} tabIndex={-1} aria-hidden="true" className="block">
            <ProductImage
              name={name}
              category={category}
              image={image ?? undefined}
              index={index}
              alt={name}
              iconSize={40}
              sizes="(min-width: 640px) 128px, 96px"
              priority={index < 4}
              className="size-24 overflow-hidden rounded-[8px] sm:size-32 pastel:rounded-[16px]"
            >
              {percentTag}
              {soldOutVeil}
            </ProductImage>
          </Link>
          <div className="absolute -right-1.5 -top-1.5 z-10">{heart}</div>
        </div>

        <div className="flex min-w-0 grow flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
          <div className="flex min-w-0 grow flex-col gap-1">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-ink-muted">
                <span className="truncate">{category || 'General'}</span>
                {brandLink && <span aria-hidden="true">·</span>}
                {brandLink}
              </span>
              {!soldOut && choice && inCartUnits > 0 && (
                <span className="rounded-full bg-brand px-2.5 py-[3px] text-[12px] font-bold text-on-brand">{inCartUnits} in cart</span>
              )}
            </div>
            <Link href={href} className="text-ink no-underline transition-colors hover:text-brand-strong">
              <h3 className="line-clamp-2 text-[15px] font-semibold leading-[1.35] sm:text-[16px]">{name}</h3>
            </Link>
            {summary && <p className="line-clamp-2 text-[13px] text-ink-muted max-sm:hidden">{summary}</p>}
            {swatches}
            <div className="pt-1">{price}</div>
            {details}
          </div>

          <div className="flex flex-col gap-2 sm:w-[200px] sm:shrink-0">
            {action}
            {alert}
            {announcement}
            {secondaryAction}
          </div>
        </div>

        {dialog}
      </article>
    );
  }

  return (
    // On the pastel skin: a round card with a soft shadow (a pastel fill in the storefront's grids, cardFills), its
    // photo on a white well inset 12px; from 1280px the price and the button share a row.
    <article className="relative flex h-full flex-col overflow-hidden rounded-[10px] border border-line bg-surface shadow-(--shadow-card) pastel:rounded-[22px] pastel:border-transparent pastel:sm:rounded-[28px]">
      <Link
        href={href}
        tabIndex={-1}
        aria-hidden="true"
        className="block pastel:mx-2 pastel:mt-2 pastel:overflow-hidden pastel:rounded-[16px] pastel:sm:mx-3 pastel:sm:mt-3 pastel:sm:rounded-[22px]"
      >
        <ProductImage
          name={name}
          category={category}
          image={image ?? undefined}
          index={index}
          alt={name}
          // The grid: 2 columns, 3 from 768px, 4 from 1280px (DESIGN.md §9).
          sizes="(min-width: 1280px) 290px, (min-width: 768px) 31vw, 48vw"
          priority={index < 4}
          className="aspect-[4/3] w-full pastel:aspect-[5/4] pastel:bg-surface"
        >
          {percentTag}
          {inCartTag}
          {soldOutVeil}
        </ProductImage>
      </Link>
      <div className="absolute right-1 top-1 z-10 pastel:right-2.5 pastel:top-2.5 pastel:sm:right-[18px] pastel:sm:top-[18px]">{heart}</div>

      <div className="flex grow flex-col gap-1 p-2.5 sm:px-3.5 sm:pb-3.5 sm:pt-3 pastel:sm:px-5 pastel:sm:pb-[18px] pastel:sm:pt-3.5">
        <span className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-ink-muted pastel:font-extrabold pastel:uppercase pastel:tracking-[0.06em]">
          <span className="truncate">{category || 'General'}</span>
          {brandLink && <span aria-hidden="true">·</span>}
          {brandLink}
        </span>
        <Link href={href} className="text-ink no-underline transition-colors hover:text-brand-strong">
          <h3 className="line-clamp-2 min-h-[40px] text-[14px] font-semibold leading-[1.35] sm:text-[15px] pastel:font-extrabold pastel:sm:min-h-[43px] pastel:sm:text-[16px]">
            {name}
          </h3>
        </Link>
        {/* Always a line, so the price rows of a grid row line up. */}
        <span className="truncate text-[13px] text-ink-muted max-sm:hidden" aria-hidden={summary ? undefined : true}>
          {summary || ' '}
        </span>
        {swatches}

        <div className="mt-auto flex flex-col gap-2.5 pt-2">
          {/* Bottom-aligned, so the buttons of a row line up whatever the price takes. */}
          <div className="flex flex-col gap-2.5 pastel:xl:flex-row pastel:xl:items-end pastel:xl:justify-between pastel:xl:gap-3">
            <div className="flex min-w-0 flex-col gap-2.5">
              {price}
              {details}
            </div>
            {action}
          </div>
          {alert}
          {announcement}
          {secondaryAction}
        </div>
      </div>

      {dialog}
    </article>
  );
}
