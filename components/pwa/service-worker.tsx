'use client';

import { useEffect } from 'react';
import { serviceWorkerUrl } from '@/lib/pwa';

/**
 * Registers the service worker (public/sw.js) once a page has loaded, in production builds only:
 * `next dev` would keep serving its files from the worker's cache. The address carries this build's
 * version, so a deployment updates the worker; `updateViaCache: 'none'` makes the browser check
 * for it on every visit. Where it can't register (an old browser, a blocked worker), the site works
 * as before, so failures stay silent.
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .register(serviceWorkerUrl(process.env.NEXT_PUBLIC_APP_BUILD), { scope: '/', updateViaCache: 'none' })
      .catch(() => {});
  }, []);
  return null;
}
