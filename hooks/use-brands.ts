'use client';

import { useEffect, useState } from 'react';
import { authFetch } from '@/lib/client/auth-session';
import type { BrandSummary } from '@/lib/brands';

/**
 * The brands (GET /api/brands), by name; empty while they load or when they can't be loaded.
 * Customers get the active ones; `admin` asks with the admin's session, for every brand (the product
 * form keeps a switched-off brand on its products). `enabled: false` waits (the header asks only once
 * someone reaches for its "Search in" list).
 */
export function useBrands(reloadKey = 0, { admin = false, enabled = true }: { admin?: boolean; enabled?: boolean } = {}): BrandSummary[] {
  const [brands, setBrands] = useState<BrandSummary[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    (admin ? authFetch('admin', '/api/brands', { cache: 'no-store' }) : fetch('/api/brands', { cache: 'no-store' }))
      .then((response) => (response.ok ? response.json() : []))
      .then((data: unknown) => {
        if (active && Array.isArray(data)) setBrands(data as BrandSummary[]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [reloadKey, admin, enabled]);
  return brands;
}
