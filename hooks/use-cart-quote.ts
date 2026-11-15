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
  /** null while delivery by distance isn't priced: no pin yet, outside the area, or no road distance. */
  deliveryCharges: number | null;
  /** The bill's rounding (lib/bill.ts): the total is whole rupees, the items and delivery to the paisa. null without a charge. */
  roundingAdjustment: number | null;
  total: number | null;
  deliveryCharge: number;
  freeDeliveryThreshold: number;
  deliveryPricing: 'flat' | 'distance' | 'zones';
  storeLocation: LatLng | null;
  deliveryRatePerKm: number | null;
  deliveryMinCharge: number | null;
  deliveryMaxKm: number | null;
  /** The least the items must come to for an online order (0 = no minimum; lib/minimum-order.ts). */
  minimumOrderAmount: number;
  /** City zones and urgent delivery (added after the port). */
  zoneCenter?: LatLng | null;
  zoneRadiusKm?: number | null;
  withinCityCharge?: number | null;
  outsideCityCharge?: number | null;
  urgentEnabled?: boolean;
  urgentCharge?: number | null;
  delivery: {
    status: 'priced' | 'needs_location' | 'outside_area' | 'unavailable';
    /** Road km (outside the area: at least this far). */
    distanceKm: number | null;
    maxKm: number | null;
    /** Why a distance couldn't be worked out (or urgent delivery isn't offered). */
    problem: 'not_configured' | 'no_route' | 'failed' | 'urgent_off' | null;
    /** The option priced, and, with city zones, the pin's zone. */
    option?: DeliveryOption | null;
    zone?: 'within' | 'outside' | null;
    /** For the customer, when there is no charge (outside the area, no road distance). */
    message: string | null;
  };
}

const CHECK_CART = { action: 'check the prices and stock of your cart' };

/** Asks the server what the cart costs and whether it can be ordered (delivery priced at `location`, for `option`). */
export async function fetchCartQuote(cart: CartLine[], signal?: AbortSignal, location?: LatLng | null, option?: DeliveryOption | null): Promise<CartQuote> {
  const response = await fetch('/api/cart/quote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: cart.map(orderItem), ...(location && { deliveryLocation: location }), ...(option && { deliveryOption: option }) }),
    signal,
  });
  if (!response.ok) throw new UserFacingError(await responseErrorMessage(response, CHECK_CART));
  return response.json();
}

/**
 * The server's quote of the cart, asked again (after a short pause) whenever the cart or the delivery
 * pin changes. The quote's lines are in the cart's order. `quote` is null until the first answer.
 */
export function useCartQuote(cart: CartLine[] | null, location?: LatLng | null, option?: DeliveryOption | null) {
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = cart ? JSON.stringify([cart.map(orderItem), location ?? null, option ?? null]) : null;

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
      fetchCartQuote(cart, controller.signal, location, option)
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
