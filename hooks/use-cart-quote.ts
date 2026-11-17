'use client';

import { useCallback, useEffect, useState } from 'react';
import { type CartLine, orderItem } from '@/lib/client/cart';
import type { LatLng } from '@/lib/client/delivery-location';
import type { DeliveryOption } from '@/lib/delivery-options';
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
  /** null while delivery by distance isn't priced (no pin yet); 0 while the shop is to confirm it (`delivery.status` to_confirm). */
  deliveryCharges: number | null;
  /** The bill's rounding (lib/bill.ts): the total is whole rupees, the items and delivery to the paisa. null without a charge. */
  roundingAdjustment: number | null;
  total: number | null;
  deliveryCharge: number;
  freeDeliveryThreshold: number;
  deliveryPricing: 'flat' | 'distance';
  storeLocation: LatLng | null;
  deliveryBaseCharge?: number | null;
  deliveryRatePerKm: number | null;
  deliveryMinCharge: number | null;
  /** By distance: the delivery area's radius (km in a straight line from the shop). */
  deliveryMaxKm: number | null;
  /** The least the items must come to for an online order (0 = no minimum; lib/minimum-order.ts). */
  minimumOrderAmount: number;
  /** Urgent delivery (added after the port). */
  urgentEnabled?: boolean;
  urgentCharge?: number | null;
  delivery: {
    /** to_confirm: outside the delivery area (or no map): the order goes on, the shop sets the charge. */
    status: 'priced' | 'needs_location' | 'to_confirm' | 'unavailable';
    /** The km priced (road, else straight line), or how far outside the area the pin is. */
    distanceKm: number | null;
    distanceSource?: 'road' | 'straight' | null;
    maxKm: number | null;
    /** Why there is no charge: delivery by distance isn't set up, or urgent delivery isn't offered (here). */
    problem: 'not_configured' | 'urgent_off' | 'urgent_outside' | null;
    /** The option priced. */
    option?: DeliveryOption | null;
    /** For the customer, when there is no charge (to be confirmed, or not available). */
    message: string | null;
  };
}

const CHECK_CART = { action: 'check the prices and stock of your cart' };

/** Asks the server what the cart costs and whether it can be ordered (delivery priced at `location`, for `option`). */
export async function fetchCartQuote(
  cart: CartLine[],
  signal?: AbortSignal,
  location?: LatLng | null,
  option?: DeliveryOption | null,
  noPin = false,
): Promise<CartQuote> {
  const response = await fetch('/api/cart/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: cart.map(orderItem),
      ...(location && { deliveryLocation: location }),
      ...(option && { deliveryOption: option }),
      // The map couldn't load: no pin is coming, so the shop confirms the charge.
      ...(noPin && !location && { noDeliveryPin: true }),
    }),
    signal,
  });
  if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, CHECK_CART));
  return response.json();
}

/**
 * The server's quote of the cart, asked again (after a short pause) whenever the cart or the delivery
 * pin changes. The quote's lines are in the cart's order. `quote` is null until the first answer.
 */
export function useCartQuote(cart: CartLine[] | null, location?: LatLng | null, option?: DeliveryOption | null, noPin = false) {
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = cart ? JSON.stringify([cart.map(orderItem), location ?? null, option ?? null, noPin]) : null;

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
      fetchCartQuote(cart, controller.signal, location, option, noPin)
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
    // The key stands for the cart's content and the pin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  // A quote of an earlier cart (more or fewer lines) isn't shown against this one.
  const current = quote && cart && quote.lines.length === cart.length ? quote : null;
  return { quote: current, error, loading, retry };
}
