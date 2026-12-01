'use client';

import { useEffect, useState } from 'react';
import { storedStoreHours, type StoreHours } from '@/lib/store-hours';

/**
 * What the shop tells every page (GET /api/settings): the order subtotal from which delivery is free (0 =
 * never; the charge itself comes from the courier's rates by city and weight, worked out by the server),
 * the minimum order amount (0 = none), the opening hours, where pickup orders are collected, and what the
 * checkout offers.
 */
export interface StoreSettings {
  freeDeliveryThreshold: number;
  minimumOrderAmount?: number;
  /** The opening hours (Store → Store hours). */
  storeHours?: StoreHours;
  /** Where pickup orders are collected (Outlet 1). */
  pickup?: { name: string; area: string; address: string; mapsUrl: string; note: string } | null;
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
      data && Number.isFinite(Number(data.freeDeliveryThreshold))
        ? {
            freeDeliveryThreshold: Number(data.freeDeliveryThreshold) || 0,
            minimumOrderAmount: Number(data.minimumOrderAmount) || 0,
            storeHours: storedStoreHours(data.storeHours),
            pickup: data.pickup && typeof data.pickup.address === 'string' ? data.pickup : null,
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
