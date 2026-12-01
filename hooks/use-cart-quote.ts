'use client';

import { useCallback, useEffect, useState } from 'react';
import { type CartLine, orderItem } from '@/lib/client/cart';
import type { DeliveryType } from '@/lib/delivery-type';
import { responseErrorMessage, thrownErrorMessage, UserFacingError } from '@/lib/client/errors';

/** A cart line as the server prices it now (POST /api/cart/quote, lib/server/backend/pricing.ts). */
export interface QuotedLine {
  productId: number | null;
  sizeId: number | null;
  title: string;
  purchase: 'single' | 'pack' | 'bulk';
  packSize: number | null;
  /** The fewest units the line may have: the bulk minimum for bulk, else 1. */
  minQuantity?: number;
  quantity: number;
  unitPrice: number;
  originalPrice: number;
  pieces: number;
  /** Units this line can have next to the others; null when stock isn't tracked. */
  available: number | null;
  problems: string[];
  priceChanged: boolean;
}

export interface CartQuote {
  ok: boolean;
  lines: QuotedLine[];
  subtotal: number;
  /** null while a delivery has no listed city yet (`delivery.status` needs_city or unknown_city); 0 for a pickup. */
  deliveryCharges: number | null;
  /** The bill's rounding (lib/bill.ts): the total is whole rupees, the items and delivery to the paisa. null without a charge. */
  roundingAdjustment: number | null;
  total: number | null;
  /** What was priced: a delivery by courier, or a pickup from the shop. */
  deliveryType: DeliveryType;
  freeDeliveryThreshold: number;
  /** The least the items must come to for an online order (0 = no minimum; lib/minimum-order.ts). */
  minimumOrderAmount: number;
  delivery: {
    status: 'priced' | 'pickup' | 'needs_city' | 'unknown_city';
    /** The city priced, as the list names it. */
    city: string | null;
    /** Delivered free: the items reached the free-delivery amount. */
    free: boolean;
    /** For the customer, when there is no charge yet. */
    message: string | null;
  };
}

/** What the delivery is priced for: the type and, for a delivery, the city chosen. */
export interface QuoteDelivery {
  deliveryType?: DeliveryType;
  city?: string | null;
}

const CHECK_CART = { action: 'check the prices and stock of your cart' };

/** Asks the server what the cart costs and whether it can be ordered (delivery priced for the type and city). */
export async function fetchCartQuote(cart: CartLine[], signal?: AbortSignal, delivery: QuoteDelivery = {}): Promise<CartQuote> {
  const response = await fetch('/api/cart/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: cart.map(orderItem),
      ...(delivery.deliveryType && { deliveryType: delivery.deliveryType }),
      ...(delivery.city && { city: delivery.city }),
    }),
    signal,
  });
  if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, CHECK_CART));
  return response.json();
}

/**
 * The server's quote of the cart, asked again (after a short pause) whenever the cart, the delivery type
 * or the city changes. The quote's lines are in the cart's order. `quote` is null until the first answer.
 */
export function useCartQuote(cart: CartLine[] | null, delivery: QuoteDelivery = {}) {
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const deliveryType = delivery.deliveryType;
  const city = delivery.city ?? null;
  const key = cart ? JSON.stringify([cart.map(orderItem), deliveryType ?? null, city]) : null;

  useEffect(() => {
    if (!cart || key === null) return;
    if (cart.length === 0) {
      setQuote(null);
      setError('');
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      fetchCartQuote(cart, controller.signal, { deliveryType, city })
        .then((next) => {
          setQuote(next);
          setError('');
        })
        .catch((failure) => {
          if (!controller.signal.aborted) setError(thrownErrorMessage(failure, CHECK_CART));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // The key stands for the cart's content, the type and the city.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  // A quote of an earlier cart (more or fewer lines) isn't shown against this one.
  const current = quote && cart && quote.lines.length === cart.length ? quote : null;
  return { quote: current, error, loading, retry };
}
