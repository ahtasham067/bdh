'use client';

import { useCallback, useEffect, useState } from 'react';
import type { DeliveryCity } from '@/lib/delivery-cities';

/**
 * The shop's city list (GET /api/cities): the cities Leopards delivers to, by Leopards' own names
 * (lib/delivery-cities.ts). Empty while no list is saved: delivery is then not available, only pickup.
 * `loaded` is false until the answer is in (nothing is decided before), `failed` when it couldn't be read.
 */
export interface DeliveryCitiesState {
  cities: DeliveryCity[];
  loaded: boolean;
  failed: boolean;
  /** Asks again (after "Update Leopards cities", or a failed request). */
  reload: () => void;
}

// One request per page load, shared by every component that asks; a failure is asked again next time.
let cached: Promise<DeliveryCity[] | null> | null = null;

function loadCities(): Promise<DeliveryCity[] | null> {
  cached ??= fetch('/api/cities', { cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : null))
    .then((data: { cities?: unknown } | null) =>
      data && Array.isArray(data.cities)
        ? data.cities
            .map((entry) => (entry && typeof (entry as { name?: unknown }).name === 'string' ? (entry as { name: string }).name.trim() : ''))
            .filter(Boolean)
            .map((name): DeliveryCity => ({ name, id: null }))
        : null,
    )
    .catch(() => null)
    .then((cities) => {
      if (!cities) cached = null;
      return cities;
    });
  return cached;
}

export function useDeliveryCities(): DeliveryCitiesState {
  const [state, setState] = useState<{ cities: DeliveryCity[]; loaded: boolean; failed: boolean }>({ cities: [], loaded: false, failed: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void loadCities().then((cities) => {
      if (live) setState(cities ? { cities, loaded: true, failed: false } : { cities: [], loaded: true, failed: true });
    });
    return () => {
      live = false;
    };
  }, [attempt]);

  const reload = useCallback(() => {
    cached = null;
    setState((previous) => ({ ...previous, loaded: false }));
    setAttempt((count) => count + 1);
  }, []);

  return { ...state, reload };
}
