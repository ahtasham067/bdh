'use client';

import { useCallback, useEffect, useState } from 'react';
import type { OrderingStatus } from '@/lib/delivery-slots';

// Whether the shop takes orders today, and the delivery times on offer (GET /api/ordering), as the
// server works them out on the shop's clock. Browsing pages share one request per page load; the cart,
// checkout and manual order pages ask again (fresh) whenever they need to.

let cached: Promise<OrderingStatus | null> | null = null;

/** A fresh status from the server; null when it can't be loaded. */
export async function fetchOrdering(): Promise<OrderingStatus | null> {
  try {
    const response = await fetch('/api/ordering', { cache: 'no-store' });
    if (!response.ok) return null;
    const data = (await response.json()) as OrderingStatus;
    return typeof data?.open === 'boolean' && Array.isArray(data.options) ? data : null;
  } catch {
    return null;
  }
}

function loadOrdering(): Promise<OrderingStatus | null> {
  cached ??= fetchOrdering().then((status) => {
    // A failed request is tried again by the next component that asks.
    if (!status) cached = null;
    return status;
  });
  return cached;
}

/**
 * The ordering status; null while it loads (or when it can't be loaded). `refresh` asks the server
 * again, e.g. after an order was refused because a delivery time had just closed.
 */
export function useOrdering({ fresh = false, pollMs }: { fresh?: boolean; pollMs?: number } = {}) {
  const [status, setStatus] = useState<OrderingStatus | null>(null);

  const refresh = useCallback(async () => {
    const next = await fetchOrdering();
    if (next) {
      cached = Promise.resolve(next);
      setStatus(next);
    }
    return next;
  }, []);

  useEffect(() => {
    let active = true;
    (fresh ? fetchOrdering() : loadOrdering()).then((loaded) => {
      if (active && loaded) setStatus(loaded);
    });
    const timer = pollMs ? setInterval(() => void refresh(), pollMs) : undefined;
    return () => {
      active = false;
      if (timer) clearInterval(timer);
    };
  }, [fresh, pollMs, refresh]);

  return { status, refresh };
}
