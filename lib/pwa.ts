import { BRAND } from '@/lib/brand';

// The installable app: the web app manifest (app/manifest.ts), the service worker (public/sw.js,
// registered by components/pwa/service-worker.tsx), its offline page (app/offline/route.ts) and the
// Android app on Google Play, a Trusted Web Activity of this site (docs/ANDROID_APP.md).

/** The app's name on the home screen, in the app drawer and on Google Play. */
export const APP_NAME = BRAND.shortName;

/**
 * The Android app's package name; public/.well-known/assetlinks.json names it too.
 * TODO(BDH): the package name chosen when the app is first published (it can't change afterwards).
 */
export const ANDROID_PACKAGE = 'pk.bdh.app';

/** The iOS app's bundle ID (the same as the Android package); the app links file names it (lib/server/app-links.ts). */
export const IOS_BUNDLE_ID = 'pk.bdh.app';

/**
 * The app's own address scheme (bdh-app, app.config.ts `scheme`): the page that brings a customer back
 * from PayFast opens the app with it (lib/server/payments/app.ts).
 */
export const APP_SCHEME = 'bdh';

/** The installed app's colours: the status bar in the blue of the utility bar, the splash screen in the page's baby blue (app/theme-pastel.css). */
export const APP_THEME_COLOR = '#2F4A9E';
export const APP_BACKGROUND_COLOR = '#DCEBF7';

export const SERVICE_WORKER_PATH = '/sw.js';

/** The page the service worker shows when a page can't load: no connection. */
export const OFFLINE_PATH = '/offline';

/**
 * The service worker's address for this build. A new deployment changes the version, so browsers
 * install the new worker, which deletes the caches of the old one.
 */
export function serviceWorkerUrl(version: string | undefined): string {
  return `${SERVICE_WORKER_PATH}?v=${encodeURIComponent(version?.trim() || 'dev')}`;
}
