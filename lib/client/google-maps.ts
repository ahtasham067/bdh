import { importLibrary, setOptions } from '@googlemaps/js-api-loader';

// The Google Maps JavaScript API for the delivery-location maps (components/ink/location-map.tsx;
// docs/GOOGLE_MAPS.md): loaded once, in the browser, on the first map shown. The browser key
// (NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) is restricted to the site's addresses and to the Maps JavaScript
// API; the Map ID (NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID, Google's DEMO_MAP_ID until one is made) is what
// Advanced Markers need. Every way it can fail ends in a MapsUnavailableError, so the page carries on
// without the map: no key, the script blocked or offline, a key Google refuses (gm_authFailure, which
// can also come after the map has loaded), or no answer in time.

export const MAPS_BROWSER_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() ?? '';
export const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID?.trim() || 'DEMO_MAP_ID';

const TIMEOUT_MS = 15_000;

export type MapsUnavailableReason = 'no_key' | 'blocked' | 'auth' | 'timeout';

export class MapsUnavailableError extends Error {
  constructor(readonly reason: MapsUnavailableReason) {
    super(`Google Maps unavailable: ${reason}`);
  }
}

export interface GoogleMapsLibraries {
  maps: google.maps.MapsLibrary;
  marker: google.maps.MarkerLibrary;
}

declare global {
  interface Window {
    /** Called by the Maps JavaScript API when Google refuses the key (wrong site, API off, billing). */
    gm_authFailure?: () => void;
  }
}

let loading: Promise<GoogleMapsLibraries> | null = null;
let authFailed = false;
const authListeners = new Set<() => void>();

/** Tells `listener` when Google refuses the key, even after the map has loaded; returns the unsubscribe. */
export function onMapsAuthFailure(listener: () => void): () => void {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

/** The maps and marker libraries, or a MapsUnavailableError. */
export function loadGoogleMaps(): Promise<GoogleMapsLibraries> {
  if (!MAPS_BROWSER_KEY) return Promise.reject(new MapsUnavailableError('no_key'));
  if (authFailed) return Promise.reject(new MapsUnavailableError('auth'));
  if (loading) return loading;

  let rejectAuth: (error: MapsUnavailableError) => void = () => undefined;
  const refused = new Promise<never>((_, reject) => {
    rejectAuth = reject;
  });
  window.gm_authFailure = () => {
    authFailed = true;
    console.warn('Google Maps refused the key: check its website restrictions, the Maps JavaScript API and billing (docs/GOOGLE_MAPS.md).');
    rejectAuth(new MapsUnavailableError('auth'));
    authListeners.forEach((listener) => listener());
  };
  setOptions({ key: MAPS_BROWSER_KEY, v: 'weekly', language: 'en', region: 'PK' });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MapsUnavailableError('timeout')), TIMEOUT_MS);
  });
  const libraries = Promise.all([importLibrary('maps'), importLibrary('marker')]).then(
    ([maps, marker]) => ({ maps, marker }),
    () => {
      throw new MapsUnavailableError('blocked');
    },
  );
  loading = Promise.race([libraries, refused, late]).finally(() => clearTimeout(timer));
  // A failure stays a failure for this page view (Google's loader loads once per page).
  loading.catch(() => undefined);
  return loading;
}
