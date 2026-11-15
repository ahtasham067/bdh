'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Trash2 } from 'lucide-react';
import { inkButton, inkLink } from '@/components/ink/button';
import { CartIcon } from '@/components/ink/icons';
import { Notice } from '@/components/ink/notice';
import { PageHead } from '@/components/ink/page-head';
import { ProductImage } from '@/components/ink/product-image';
import { RoundingRow } from '@/components/ink/rounding-row';
import { ShellMessage, StoreShell } from '@/components/ink/store-shell';
import { useCartQuote, type QuotedLine } from '@/hooks/use-cart-quote';
import { useOrdering } from '@/hooks/use-ordering';
import {
  type CartLine,
  cartSnapshot,
  lineDetails,
  lineKey,
  lineTitle,
  readCart,
  removeLine,
  repriceLines,
  setLineQuantity,
  subscribeCart,
} from '@/lib/client/cart';
import { unitName } from '@/lib/client/purchase';
import { bill, itemsSubtotal } from '@/lib/bill';
import { formatCurrency } from '@/lib/currency';
import { lineTotal } from '@/lib/money';
import { NORMAL_DELIVERY_NOTE } from '@/lib/delivery-options';
import { closedMessage } from '@/lib/delivery-slots';
import { minimumOrderHint, minimumOrderShortfall } from '@/lib/minimum-order';

const noCartOnServer = () => null;

const stepButton =
  'h-full w-11 text-[20px] text-ink transition-colors outline-brand-strong hover:bg-paper-hover focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:pointer-events-none disabled:opacity-40';

export default function CartPage() {
  // The cart as stored, followed live: the header and other tabs change it too.
  const snapshot = useSyncExternalStore(subscribeCart, cartSnapshot, noCartOnServer);
  const cart = useMemo<CartLine[] | null>(() => (snapshot === null ? null : readCart()), [snapshot]);
  // What the store charges now and how many can be bought, per line.
  const { quote, error: quoteError, loading: quoteLoading, retry } = useCartQuote(cart);
  const [priceNotes, setPriceNotes] = useState<string[]>([]);
  const [lineMessages, setLineMessages] = useState<Record<string, string>>({});
  // A day off: the cart stays, but checkout waits for the day orders open again.
  const { status: ordering } = useOrdering({ fresh: true });

  // A price that changed since the item went into the cart: the cart takes the new price, and says so.
  useEffect(() => {
    if (!quote || !cart) return;
    const changed = quote.lines
      .map((quoted, index) => ({ quoted, line: cart[index] }))
      .filter(({ quoted, line }) => line && quoted.priceChanged && quoted.problems.length === 1);
    if (changed.length === 0) return;
    setPriceNotes(changed.map(({ quoted }) => `The price of “${quoted.title}” is now ${formatCurrency(quoted.unitPrice)}.`));
    repriceLines(changed.map(({ quoted, line }) => ({ line, price: quoted.unitPrice, originalPrice: quoted.originalPrice })));
  }, [quote, cart]);

  if (cart === null) {
    return (
      <StoreShell>
        <ShellMessage>Loading cart...</ShellMessage>
      </StoreShell>
    );
  }

  const quotedFor = (index: number): QuotedLine | undefined => quote?.lines[index];
  const localSubtotal = itemsSubtotal(cart.map((item) => ({ unitPrice: Number(item.price), quantity: item.quantity })));
  const subtotal = quote?.subtotal ?? localSubtotal;
  const deliveryCharges = quote?.deliveryCharges;
  // The bill (lib/bill.ts), as the server totals the order: only the total is rounded to a whole rupee.
  const totals = bill(subtotal, deliveryCharges ?? null);
  const threshold = quote?.freeDeliveryThreshold ?? 0;
  const problemCount = quote ? quote.lines.filter((line) => line.problems.length > 0).length : 0;
  // The minimum order (items, before delivery), against the server's subtotal once it answers.
  const minimum = quote?.minimumOrderAmount ?? 0;
  const shortfall = quote ? minimumOrderShortfall(subtotal, minimum) : 0;
  const closed = ordering !== null && !ordering.open;
  const canCheckout = cart.length > 0 && (!quote || quote.ok) && shortfall === 0 && !closed;

  /** The fewest units a line may have: the bulk minimum for a bulk line (the server's, else the one saved), else 1. */
  const minimumOf = (line: CartLine, quoted?: QuotedLine) => (line.purchase === 'bulk' ? (quoted?.minQuantity ?? Number(line.bulkMin)) || 1 : 1);

  const setQuantity = (line: CartLine, quantity: number, quoted?: QuotedLine) => {
    const key = lineKey(line);
    const limit = quoted?.available ?? null;
    const least = minimumOf(line, quoted);
    if (limit !== null && quantity > limit) {
      const unit = line.purchase === 'pack' ? 'pack' : 'single';
      setLineMessages((current) => ({
        ...current,
        [key]: limit > 0 ? `Only ${limit} ${unitName(unit, limit)} ${limit === 1 ? 'is' : 'are'} available.` : 'This item is out of stock.',
      }));
      if (limit > 0) setLineQuantity(line, limit);
      return;
    }
    setLineMessages((current) => ({ ...current, [key]: quantity < least ? `Bulk orders start at ${least} pieces.` : '' }));
    setLineQuantity(line, Math.max(least, quantity));
  };

  return (
    <StoreShell>
      <PageHead title="Your cart" back={{ href: '/products', label: 'Back to shopping' }} />

      <div className="ink-container pb-20 pt-10">
        {cart.length === 0 ? (
          // A white panel with a butter icon square, like the home page's tiles.
          <div className="mx-auto flex max-w-[520px] flex-col items-center gap-4 rounded-panel bg-surface px-6 py-10 text-center shadow-(--shadow-card)">
            <span className="flex size-16 items-center justify-center rounded-[20px] bg-pastel-butter text-pastel-navy">
              <CartIcon size={30} />
            </span>
            <h2 className="font-display text-[24px] font-black">Your cart is empty</h2>
            <p className="text-[17px] text-ink-soft">Start shopping to add items to your cart</p>
            <Link href="/products" className={inkButton({ tone: 'solid', size: 'lg', className: 'mt-2' })}>
              Continue shopping
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="flex min-w-0 flex-col gap-4">
              {priceNotes.length > 0 && (
                <Notice tone="info" title="Some prices have changed">
                  {priceNotes.join(' ')} Your cart shows the current prices.
                </Notice>
              )}
              {quoteError && (
                <Notice tone="error">
                  {quoteError}{' '}
                  <button type="button" onClick={retry} className={inkLink}>
                    Try again
                  </button>
                </Notice>
              )}

              <ul className="flex flex-col gap-4">
                {cart.map((item, index) => {
                  const title = lineTitle(item);
                  const details = lineDetails(item);
                  const quoted = quotedFor(index);
                  const pack = item.purchase === 'pack';
                  const unit = pack ? 'pack' : 'single';
                  const least = minimumOf(item, quoted);
                  const price = quoted?.unitPrice ?? Number(item.price);
                  const original = quoted?.originalPrice ?? Number(item.originalPrice ?? item.price);
                  const discounted = original > price && price > 0;
                  const available = quoted?.available ?? null;
                  const problems = quoted?.problems.filter((problem) => !(quoted.priceChanged && problem.startsWith('The price of'))) ?? [];
                  const message = lineMessages[lineKey(item)];
                  return (
                    <li
                      key={lineKey(item)}
                      className={`flex flex-col gap-3 rounded-card border-2 bg-surface p-4 shadow-(--shadow-card) sm:p-5 ${problems.length > 0 ? 'border-tint-rose-line' : 'border-transparent'}`}
                    >
                      <div className="flex gap-4">
                        <ProductImage
                          name={item.name ?? title}
                          image={item.image}
                          index={index}
                          iconSize={36}
                          className="size-20 shrink-0 rounded-[16px] sm:size-24"
                        />

                        <div className="flex min-w-0 grow flex-col gap-1">
                          <Link
                            href={`/products/${item.product_id}`}
                            className="font-display text-[16px] font-extrabold leading-[1.2] text-ink no-underline transition-colors hover:text-brand-strong"
                          >
                            {item.name}
                          </Link>
                          {details.length > 0 && <p className="text-[14px] text-ink-muted">{details.join(' · ')}</p>}
                          <p className="flex flex-wrap items-baseline gap-x-2 text-[15px] text-ink-soft">
                            <span className={discounted ? 'font-bold text-brand-strong' : undefined}>{formatCurrency(price)}</span>
                            {discounted && <s className="text-ink-muted">{formatCurrency(original)}</s>}
                            <span>{pack ? `per pack of ${item.packSize}` : item.purchase === 'bulk' ? `each, bulk (${least} or more)` : 'each'}</span>
                          </p>
                          {pack && item.packSize && (
                            <p className="text-[14px] text-ink-muted">
                              {item.quantity} {unitName('pack', item.quantity)} = {item.quantity * item.packSize} pieces
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          aria-label={`Remove ${title}`}
                          onClick={() => removeLine(item)}
                          className={inkButton({ tone: 'control', size: 'md', className: 'w-[46px] px-0 text-sale' })}
                        >
                          <Trash2 size={20} strokeWidth={1.8} aria-hidden="true" />
                        </button>
                      </div>

                      {/* The quantity and the line total: a row of their own (under the details from 640px), so
                          neither is squeezed beside the name on a narrow phone. */}
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:pl-28">
                        <div className="flex h-11 w-fit items-center overflow-hidden rounded-full border-[1.5px] border-line-strong bg-surface">
                          <button
                            type="button"
                            aria-label={`One less ${title}`}
                            className={stepButton}
                            disabled={item.quantity <= least}
                            onClick={() => setQuantity(item, item.quantity - 1, quoted)}
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={least}
                            max={available ?? undefined}
                            aria-label={`Quantity of ${title}`}
                            value={item.quantity}
                            onChange={(e) => setQuantity(item, parseInt(e.target.value) || least, quoted)}
                            className="h-full w-12 border-x border-line bg-surface text-center text-[16px] font-bold text-ink outline-none [appearance:textfield] focus-visible:bg-tint-blue [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          />
                          <button
                            type="button"
                            aria-label={`One more ${title}`}
                            className={stepButton}
                            disabled={available !== null && item.quantity >= available}
                            onClick={() => setQuantity(item, item.quantity + 1, quoted)}
                          >
                            +
                          </button>
                        </div>
                        <p className="font-display text-[17px] font-black">{formatCurrency(lineTotal(price, item.quantity))}</p>
                      </div>
                      {available !== null && available > 0 && item.quantity >= available && problems.length === 0 && (
                        <p className="text-[14px] text-ink-muted sm:pl-28">
                          That&apos;s all we have: {available} {unitName(unit, available)} in stock.
                        </p>
                      )}

                      {(problems.length > 0 || message) && (
                        <Notice tone="error">
                          {[...problems, ...(message && problems.length === 0 ? [message] : [])].join(' ')}
                        </Notice>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            <aside className="flex h-fit flex-col gap-5 rounded-card bg-surface shadow-(--shadow-card) p-5 sm:p-6 lg:sticky lg:top-28">
              <h2 className="font-display text-[18px] font-black">Order summary</h2>
              <dl className="flex flex-col gap-3 text-[16px]">
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-soft">Subtotal</dt>
                  <dd className="font-bold">{formatCurrency(subtotal)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-soft">Delivery charges</dt>
                  <dd className="font-bold">
                    {deliveryCharges === undefined ? '…' : deliveryCharges === null ? 'At checkout' : deliveryCharges === 0 ? 'Free' : formatCurrency(deliveryCharges)}
                  </dd>
                </div>
                <RoundingRow amount={totals.roundingAdjustment} />
                <div className="flex items-center justify-between gap-4 border-t-2 border-line-strong pt-4">
                  <dt className="font-bold">Total</dt>
                  <dd className="font-display text-[22px] font-black">
                    {formatCurrency(totals.total ?? totals.subtotal)}
                    {deliveryCharges === null && <span className="ml-1 font-sans text-[15px] font-normal text-ink-muted">+ delivery</span>}
                  </dd>
                </div>
              </dl>

              {quote && threshold > 0 && subtotal < threshold && (
                <p className="rounded-[14px] bg-tint-green px-3 py-2 text-[14px] text-ink">
                  Add {formatCurrency(threshold - subtotal)} more for free delivery.
                </p>
              )}

              {shortfall > 0 && (
                <Notice tone="info" title={`Minimum order ${formatCurrency(minimum)}`}>
                  {minimumOrderHint(minimum, subtotal)} Delivery charges don&apos;t count toward it.
                </Notice>
              )}

              {closed && ordering && (
                <Notice tone="warning" title="The shop is closed today">
                  {closedMessage(ordering)} Your cart is kept for then.
                </Notice>
              )}

              <div className="flex flex-col gap-3">
                {canCheckout ? (
                  <Link href="/checkout" className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })}>
                    Proceed to checkout
                  </Link>
                ) : (
                  <>
                    <button type="button" disabled className={inkButton({ tone: 'solid', size: 'lg', className: 'w-full' })}>
                      Proceed to checkout
                    </button>
                    {problemCount > 0 && (
                      <p role="status" className="text-[14px] font-bold text-sale">
                        {problemCount === 1 ? 'One item needs your attention' : `${problemCount} items need your attention`} before
                        checkout. Please see the messages above.
                      </p>
                    )}
                  </>
                )}
                <Link href="/products" className={inkButton({ tone: 'outline', size: 'lg', className: 'w-full' })}>
                  Continue shopping
                </Link>
              </div>

              <div className="flex flex-col gap-1 border-t border-line pt-4 text-[14px] text-ink-muted">
                {quote && quote.deliveryPricing === 'zones' ? (
                  <p>
                    Delivery: {quote.withinCityCharge != null ? `${formatCurrency(quote.withinCityCharge)} within the city` : 'within the city'}
                    {quote.outsideCityCharge != null ? `, ${formatCurrency(quote.outsideCityCharge)} elsewhere in Pakistan` : ''}, worked out at checkout from your location
                    {threshold > 0 && `; free on orders of ${formatCurrency(threshold)} or more`}
                  </p>
                ) : quote && quote.deliveryPricing === 'distance' ? (
                  <p>
                    Delivery: worked out at checkout by road distance
                    {quote.deliveryRatePerKm !== null && quote.deliveryMinCharge !== null && quote.deliveryMaxKm !== null
                      ? `, ${formatCurrency(quote.deliveryRatePerKm)}/km (minimum ${formatCurrency(quote.deliveryMinCharge)}, within ${quote.deliveryMaxKm} km)`
                      : ''}
                    {threshold > 0 && `; free on orders of ${formatCurrency(threshold)} or more`}
                  </p>
                ) : (
                  quote && (
                    <p>
                      Delivery: {formatCurrency(quote.deliveryCharge)}
                      {threshold > 0 && `, free on orders of ${formatCurrency(threshold)} or more`}
                    </p>
                  )
                )}
                {quote && <p>{NORMAL_DELIVERY_NOTE}</p>}
                {quote?.urgentEnabled && quote.urgentCharge != null && <p>Urgent delivery in the city: {formatCurrency(quote.urgentCharge)}, at a time you choose</p>}
                {minimum > 0 && <p>Minimum order: {formatCurrency(minimum)} in items, before delivery</p>}
                <p>Cash on delivery available</p>
                {quoteLoading && <p aria-live="polite">Checking prices and stock…</p>}
              </div>
            </aside>
          </div>
        )}
      </div>
    </StoreShell>
  );
}
