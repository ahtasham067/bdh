'use client';

import { useEffect, useState } from 'react';
import { storedStoreHours, type StoreHours } from '@/lib/store-hours';

/**
 * The delivery rule the admin sets (GET /api/settings): a fixed charge, or by road distance from the
 * shop (a rate per km, a minimum charge, a maximum distance); free from a subtotal (0 = never). Also
 * the minimum order amount (0 = none).
 */
export interface StoreSettings {
  /** The fixed charge (used only when deliveryPricing is 'flat'). */
  deliveryCharge: number;
  freeDeliveryThreshold: number;
  deliveryPricing?: 'flat' | 'distance' | 'zones';
  storeLocation?: { lat: number; lng: number } | null;
  deliveryRatePerKm?: number | null;
  deliveryMinCharge?: number | null;
  deliveryMaxKm?: number | null;
  minimumOrderAmount?: number;
  /** The opening hours (Store → Store hours). */
  storeHours?: StoreHours;
  /** City zones (added after the port): the "within the city" circle and the charges in and outside it. */
  zoneCenter?: { lat: number; lng: number } | null;
  zoneRadiusKm?: number | null;
  withinCityCharge?: number | null;
  outsideCityCharge?: number | null;
  /** Urgent delivery: offered or not, and its charge. */
  urgentEnabled?: boolean;
  urgentCharge?: number | null;
  /** Whether the checkout's place search (Google Places) is set up. */
  placesEnabled?: boolean;
  /** Whether checkout orders are confirmed on WhatsApp (lib/server/whatsapp.ts). */
  whatsappConfirmation?: boolean;
  /** The online ways to pay offered at checkout (lib/payments.ts); empty when online payment is off. */
  onlinePaymentMethods?: string[];
  /** PayFast's sandbox (test payments only) or live. */
  onlinePaymentsMode?: 'sandbox' | 'live' | null;
  /** How long an order waits for its online payment (minutes). */
  onlinePaymentsTimeout?: number | null;
}

const numberOrNull = (value: unknown) => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));

// One request per page load, shared by every component that asks (the announcement bar, the cart).
let cached: Promise<StoreSettings | null> | null = null;

function loadSettings(): Promise<StoreSettings | null> {
  cached ??= fetch('/api/settings')
    .then((response) => (response.ok ? response.json() : null))
    .then((data) =>
      data && Number.isFinite(Number(data.deliveryCharge))
        ? {
            deliveryCharge: Number(data.deliveryCharge),
            freeDeliveryThreshold: Number(data.freeDeliveryThreshold) || 0,
            deliveryPricing:
              data.deliveryPricing === 'distance' ? ('distance' as const) : data.deliveryPricing === 'zones' ? ('zones' as const) : ('flat' as const),
            storeLocation: data.storeLocation ?? null,
            deliveryRatePerKm: numberOrNull(data.deliveryRatePerKm),
            deliveryMinCharge: numberOrNull(data.deliveryMinCharge),
            deliveryMaxKm: numberOrNull(data.deliveryMaxKm),
            minimumOrderAmount: Number(data.minimumOrderAmount) || 0,
            storeHours: storedStoreHours(data.storeHours),
            zoneCenter: data.zoneCenter ?? null,
            zoneRadiusKm: numberOrNull(data.zoneRadiusKm),
            withinCityCharge: numberOrNull(data.withinCityCharge),
            outsideCityCharge: numberOrNull(data.outsideCityCharge),
            urgentEnabled: data.urgentEnabled === true,
            urgentCharge: numberOrNull(data.urgentCharge),
            placesEnabled: data.placesEnabled === true,
            whatsappConfirmation: data.whatsappConfirmation === true,
            onlinePaymentMethods:
              data.onlinePayments?.enabled === true && Array.isArray(data.onlinePayments.methods)
                ? (data.onlinePayments.methods as unknown[]).filter((entry): entry is string => typeof entry === 'string')
                : [],
            onlinePaymentsTimeout: numberOrNull(data.onlinePayments?.timeoutMinutes),
            onlinePaymentsMode:
              data.onlinePayments?.mode === 'live' ? ('live' as const) : data.onlinePayments?.mode === 'sandbox' ? ('sandbox' as const) : null,
          }
        : null,
    )
    .catch(() => null)
    .then((settings) => {
      // A failed request is tried again by the next component that asks.
      if (!settings) cached = null;
      return settings;
    });
  return cached;
}

/** Forgets the loaded settings, after the admin changed them. */
export function refreshStoreSettings(): void {
  cached = null;
}

/** The store settings; null while they load (or when they can't be loaded). */
export function useStoreSettings(): StoreSettings | null {
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  useEffect(() => {
    let active = true;
    loadSettings().then((loaded) => {
      if (active) setSettings(loaded);
    });
    return () => {
      active = false;
    };
  }, []);
  return settings;
}

/** What a fixed delivery charge comes to for a subtotal (the server charges the same). */
export function deliveryChargeFor(subtotal: number, settings: StoreSettings): number {
  return settings.freeDeliveryThreshold > 0 && subtotal >= settings.freeDeliveryThreshold ? 0 : settings.deliveryCharge;
}
