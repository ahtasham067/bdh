// The shop's service worker (lib/pwa.ts; registered by components/pwa/service-worker.tsx, production
// builds only). It makes the installed app start fast and shows a friendly page without a connection.
// It never changes what a page or request does when the network works:
// - Pages always come from the network (prices, stock and accounts are live). Only when a page can't
//   load at all does it answer with /offline. No page is ever cached.
// - It keeps copies of the build's files (/_next/static, named by their content), the app's icons and
//   product photos, so they load from the phone.
// - The API, the admin, the cart, checkout, login and account pages, Next's page data (RSC) and every
//   other site (the Meta Pixel…) are never touched: they go to the network as without a worker.
// The registration's ?v= (the build) names the caches. A new deployment installs a new worker, which
// deletes the old caches when it takes over.

const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const STATIC_CACHE = `bdh-static-${VERSION}`;
const IMAGE_CACHE = `bdh-images-${VERSION}`;
const OFFLINE_URL = '/offline';
const MAX_IMAGES = 150;

// Pages and requests the worker leaves alone (also for the address-bar request of a page: a private
// page that can't load still gets the offline page, but nothing about it is kept).
const PRIVATE = /^\/(api|admin|_vercel|cart|checkout|login|register|forgot-password|reset-password|change-password|account|orders|order-confirmation|wishlist)(\/|$)/;

// The app's own pictures: icons, favicons, the placeholder and share images.
const APP_IMAGE = /^\/(icons\/|screenshots\/|favicon|icon|apple-|safari-pinned-tab|placeholder|og-default-image)/;

const PHOTO_HOST = 'res.cloudinary.com';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll([OFFLINE_URL, '/icons/icon-192.png']))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = [STATIC_CACHE, IMAGE_CACHE];
      for (const name of await caches.keys()) if (name.startsWith('bdh-') && !keep.includes(name)) await caches.delete(name);
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    event.respondWith(page(event));
    return;
  }

  if (url.origin === self.location.origin) {
    if (PRIVATE.test(url.pathname) || url.searchParams.has('_rsc') || request.headers.has('RSC')) return;
    if (url.pathname.startsWith('/_next/static/')) event.respondWith(cacheFirst(request));
    else if (APP_IMAGE.test(url.pathname)) event.respondWith(staleWhileRevalidate(event, STATIC_CACHE, request));
    return;
  }

  if (url.hostname === PHOTO_HOST && request.destination === 'image') {
    // Fetched in CORS mode (Cloudinary allows any origin), so the copy is a readable response, not an opaque one.
    event.respondWith(staleWhileRevalidate(event, IMAGE_CACHE, new Request(url.href, { mode: 'cors', credentials: 'omit' })));
  }
});

/** A page: from the network, as always; the offline page only when there is no network. */
async function page(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    const offline = await caches.match(OFFLINE_URL);
    return offline || Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

/** The kept copy at once (when there is one), refreshed from the network for next time. */
async function staleWhileRevalidate(event, cacheName, request) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const refreshed = fetch(request)
    .then(async (response) => {
      if (response.ok && response.type !== 'opaque') {
        await cache.put(request, response.clone());
        if (cacheName === IMAGE_CACHE) await trim(cache);
      }
      return response;
    })
    .catch(() => undefined);
  if (cached) {
    event.waitUntil(refreshed);
    return cached;
  }
  return (await refreshed) || Response.error();
}

/** Keeps the photo cache to the newest MAX_IMAGES. */
async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_IMAGES))) await cache.delete(key);
}
