// The Meta Pixel in the browser: the one place the pages talk to it. components/analytics/meta-pixel.tsx
// loads Meta's script and sends PageView on every page shown; the shop's pages send the standard
// events with the parameters built here from the real product, cart and order. Nothing is sent
// without a Pixel ID (lib/meta-pixel.ts), on admin pages, or from a guest's order link (its token).

import { bill } from '@/lib/bill';
import type { CartItem, CartLine } from '@/lib/client/cart';
import { listingPrice, type ProductJson } from '@/lib/client/purchase';
import { lineTotal } from '@/lib/money';
import {
  contentIds,
  hasPrivateFragment,
  hasPrivateQuery,
  isAdminPath,
  META_PIXEL_ID,
  pixelMoney,
  PIXEL_CURRENCY,
  purchaseEventId,
  purchaseParams,
  type PixelContent,
  type PixelOrder,
} from '@/lib/meta-pixel';

export type PixelEvent = 'PageView' | 'ViewContent' | 'Search' | 'AddToCart' | 'InitiateCheckout' | 'Purchase' | 'Lead' | 'Contact';

/** Meta's `fbq`: called before its script has loaded, it queues the calls for it. */
type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
  disablePushState?: boolean;
  allowDuplicatePageViews?: boolean;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

/**
 * `fbq`, set up on first use as Meta's base code does (its script then takes over the queue), with the
 * Pixel initialised once. Null on the server, without a Pixel ID, on admin pages, and while the address
 * holds a guest's order token (Meta would record it with the page address).
 */
function pixel(): Fbq | null {
  if (!META_PIXEL_ID || typeof window === 'undefined') return null;
  if (isAdminPath(window.location.pathname) || hasPrivateFragment(window.location.hash) || hasPrivateQuery(window.location.search)) return null;
  if (!window.fbq) {
    const fbq = function (...args: unknown[]) {
      if (fbq.callMethod) fbq.callMethod.call(fbq, ...args);
      else fbq.queue.push(args);
    } as Fbq;
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = '2.0';
    fbq.queue = [];
    // PageView is sent on each change of page by components/analytics/meta-pixel.tsx (once per address),
    // so not also by Meta's own watch on the browser history (which would count some pages twice).
    // Without that watch Meta's script drops every PageView after a page load's first: hence the second.
    fbq.disablePushState = true;
    fbq.allowDuplicatePageViews = true;
    window.fbq = fbq;
    window._fbq ??= fbq;
    fbq('init', META_PIXEL_ID);
  }
  return window.fbq;
}

/** Sends a standard event; `eventId` lets Meta match it with the server's copy (Purchase). */
export function trackPixel(event: PixelEvent, params?: Record<string, unknown>, eventId?: string): void {
  const fbq = pixel();
  if (!fbq) return;
  if (eventId) fbq('track', event, params ?? {}, { eventID: eventId });
  else if (params) fbq('track', event, params);
  else fbq('track', event);
}

function productIdOf(item: CartItem): string {
  return String(item.product_id ?? Number.parseInt(String(item.id), 10));
}

/** ViewContent's parameters: the product and the price it is listed at (the cheapest way to buy it). */
export function viewContentParams(product: ProductJson & { category?: string | null; priceRange?: string | null }) {
  return {
    content_ids: [String(product.id)],
    content_name: product.name,
    content_type: 'product',
    ...(product.category && { content_category: product.category }),
    value: listingPrice(product).price,
    currency: PIXEL_CURRENCY,
  };
}

/** AddToCart's parameters: `quantity` units (pieces, sizes or packs) of the cart line `item`. */
export function addToCartParams(item: CartItem, quantity: number) {
  const id = productIdOf(item);
  const price = pixelMoney(item.price);
  return {
    content_ids: [id],
    ...(item.name && { content_name: item.name }),
    content_type: 'product',
    contents: [{ id, quantity, item_price: price }],
    value: lineTotal(price, quantity),
    currency: PIXEL_CURRENCY,
    quantity,
  };
}

/** InitiateCheckout's parameters: the cart's lines and their value (`subtotal`, the server's when it answered). */
export function checkoutParams(lines: CartLine[], subtotal: number) {
  const contents: PixelContent[] = lines.map((line) => ({ id: productIdOf(line), quantity: line.quantity, item_price: pixelMoney(line.price) }));
  return {
    content_ids: contentIds(contents),
    contents,
    content_type: 'product',
    num_items: contents.reduce((sum, content) => sum + content.quantity, 0),
    value: subtotal,
    currency: PIXEL_CURRENCY,
  };
}

/** Search's parameters: what was searched for, and in which category when it was one category's page. */
export function searchEventParams(term: string, category?: string | null) {
  return { search_string: term, ...(category && { content_category: category }) };
}

/** The server's final quote of a cart (hooks/use-cart-quote.ts), as much as Purchase needs. */
interface PlacedQuote {
  lines: { productId: number | null; unitPrice: number; quantity: number }[];
  subtotal: number;
  deliveryCharges: number | null;
  total: number | null;
}

/**
 * Checkout's Purchase, sent the moment the server has placed the order (not from the confirmation page,
 * whose address holds a guest's order token): the order as the server's final quote priced it, which is
 * what it charged. It is sent once per order placed, never on a refresh or a later visit, with the
 * server copy's event id (lib/server/meta-capi.ts), so Meta counts the order once.
 */
export function trackPurchase(orderId: string | number, quote: PlacedQuote): void {
  const order: PixelOrder = {
    id: orderId,
    // The bill's total (whole rupees, lib/bill.ts), as the server charged it.
    total: quote.total ?? bill(quote.subtotal, quote.deliveryCharges ?? 0).total ?? quote.subtotal,
    items: quote.lines.map((line) => ({ id: line.productId, price: line.unitPrice, quantity: line.quantity })),
  };
  trackPixel('Purchase', purchaseParams(order), purchaseEventId(orderId));
}
