'use client';

import { useEffect, useState } from 'react';
import type { BrandSummary } from '@/lib/brands';

/** The brands (GET /api/brands), by name; empty while they load or when they can't be loaded. */
export function useBrands(reloadKey = 0): BrandSummary[] {
  const [brands, setBrands] = useState<BrandSummary[]>([]);
  useEffect(() => {
    let active = true;
    fetch('/api/brands', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : []))
      .then((data: unknown) => {
        if (active && Array.isArray(data)) setBrands(data as BrandSummary[]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [reloadKey]);
  return brands;
}
