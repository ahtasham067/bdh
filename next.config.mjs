// Security headers on every response (docs/SECURITY_AUDIT.md, S4).
// The CSP allows inline scripts and styles: Next's App Router bootstraps with inline scripts, and
// nonces would make every page dynamic. It still blocks scripts, frames, fonts and connections from
// anywhere else, and the site from being framed. Vercel Analytics and Speed Insights load from
// /_vercel on the same origin. Images may come from any https host (Cloudinary, product photos).
// `next dev` also needs eval and a websocket for fast refresh; production builds get neither.
// The delivery-location maps are Google Maps (lib/client/google-maps.ts; docs/GOOGLE_MAPS.md): its
// hosts, blob: workers and Google's fonts and styles, from Google's CSP guide (allowlist form:
// https://developers.google.com/maps/documentation/javascript/content-security-policy), in every page's
// policy since pages change without reloading. The guide also lists 'unsafe-eval'; production leaves
// it out (docs/SECURITY_AUDIT.md S4) unless the live map is shown to need it.
// The Meta Pixel (components/analytics/meta-pixel.tsx) loads its script from connect.facebook.net and
// sends events to www.facebook.com (an image, or a beacon / fetch).
const development = process.env.NODE_ENV !== 'production';

// Online payment (docs/PAYMENTS.md): checkout posts a form to PayFast's hosted page, so form-action
// allows that one origin, and only while PayFast is configured (lib/server/payments/payfast.ts picks the
// same host: PAYFAST_API_BASE, else the sandbox or live host of PAYFAST_MODE).
function paymentFormOrigin() {
  // Online payment is off unless switched on (lib/server/payments/payfast.ts).
  if (process.env.PAYFAST_ENABLED?.trim() !== 'true') return '';
  const mode = process.env.PAYFAST_MODE?.trim();
  if (mode !== 'sandbox' && mode !== 'live') return '';
  const base = process.env.PAYFAST_API_BASE?.trim() || (mode === 'live' ? 'https://ipg1.apps.net.pk' : 'https://ipguat.apps.net.pk');
  try {
    return new URL(base).origin;
  } catch {
    return '';
  }
}
const paymentOrigin = paymentFormOrigin();
// Google Maps' scripts (Google's CSP guide, allowlist form).
const GOOGLE_MAPS_SCRIPTS = 'https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.ggpht.com https://*.googleusercontent.com';
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://connect.facebook.net ${GOOGLE_MAPS_SCRIPTS} blob:${development ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' https://www.facebook.com https://connect.facebook.net https://*.googleapis.com https://*.google.com https://*.gstatic.com data: blob:${development ? ' ws: wss:' : ''}`,
  "worker-src 'self' blob:",
  // The store's map on the contact page, Google Maps' own frames, and the ordering tutorial's YouTube
  // player (privacy-enhanced domain).
  'frame-src https://www.google.com https://*.google.com https://www.youtube-nocookie.com',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  `form-action 'self'${paymentOrigin ? ` ${paymentOrigin}` : ''}`,
  "object-src 'none'",
].join('; ');

// The service worker (public/sw.js) runs under its own policy: it only fetches the site's files and
// the product photos it keeps (Cloudinary), and runs no other script.
const serviceWorkerPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "connect-src 'self' https://res.cloudinary.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

// geolocation=(self): the delivery pin at checkout and in the admin ("Use my current location"); no other site.
const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Type errors fail the build (`npm run typecheck` runs in CI too).
  typescript: {
    ignoreBuildErrors: false,
  },
  poweredByHeader: false,
  // The product workbook's exceljs runs from node_modules with Node's own require instead of being
  // bundled: its unzipper (pinned past the audit advisories by the `overrides` in package.json) has
  // an optional S3 reader requiring @aws-sdk/client-s3, which isn't installed and is never called.
  serverExternalPackages: ['exceljs'],
  env: {
    // This build's version: the service worker's address carries it (lib/pwa.ts), so each deployment
    // updates the worker. The commit on Vercel and in GitHub Actions, the build time elsewhere.
    NEXT_PUBLIC_APP_BUILD: (process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || Date.now().toString(36)).slice(0, 12),
  },
  images: {
    // Product and category photos are Cloudinary URLs, sized and compressed by Cloudinary
    // (lib/images.ts), so no Vercel image optimization quota is used.
    unoptimized: true,
  },
  async redirects() {
    return [
      // Brand pages live at /brands/<slug>; the singular form people type (and older links) lands there.
      { source: '/brand', destination: '/brands', permanent: true },
      { source: '/brand/:slug', destination: '/brands/:slug', permanent: true },
      // There is no order tracking page: a customer's orders are under "My orders" (/orders), so old
      // links and bookmarks to a tracking address land there.
      { source: '/track-order', destination: '/orders', permanent: true },
      { source: '/track', destination: '/orders', permanent: true },
    ];
  },
  async headers() {
    // Later entries win for the same header: the worker gets its own policy and is never cached by
    // the browser's HTTP cache, so a new deployment's worker is found at once.
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Security-Policy', value: serviceWorkerPolicy },
        ],
      },
      // Android checks it to open the app without the browser's address bar (docs/ANDROID_APP.md).
      { source: '/.well-known/assetlinks.json', headers: [{ key: 'Content-Type', value: 'application/json' }] },
    ];
  },
};

export default nextConfig;
