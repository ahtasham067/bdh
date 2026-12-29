// Security headers on every response (docs/SECURITY_AUDIT.md, S4).
// The CSP allows inline scripts and styles: Next's App Router bootstraps with inline scripts, and
// nonces would make every page dynamic. It still blocks scripts, frames, fonts and connections from
// anywhere else, and the site from being framed. Vercel Analytics and Speed Insights load from
// /_vercel on the same origin. Images may come from any https host (Cloudinary, product photos).
// `next dev` also needs eval and a websocket for fast refresh; production builds get neither.
// No page loads the Google Maps JavaScript API any more (delivery is priced by city and weight): the
// contact page's map is Google's keyless embed, a frame from www.google.com.
// The Meta Pixel (components/analytics/meta-pixel.tsx) loads its script from connect.facebook.net and
// sends events to www.facebook.com (an image, or a beacon / fetch).
const development = process.env.NODE_ENV !== 'production';

// Online payment (docs/PAYFAST.md): checkout posts a form to PayFast's hosted page, so form-action
// allows that one origin, and only while PayFast is configured (lib/server/payments/payfast.ts picks the
// same host: PAYFAST_API_BASE, else the sandbox or live host of PAYFAST_ENV, never the other one's).
const PAYFAST_HOSTS = { sandbox: 'https://ipguat.apps.net.pk', live: 'https://ipg1.apps.net.pk' };
/** A setting as lib/server/env-value.ts reads it: trimmed, one pair of surrounding quotes dropped. */
function envSetting(name) {
  const value = (process.env[name] ?? '').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim();
  return /^(["'`]).*\1$/s.test(value) && value.length >= 2 ? value.slice(1, -1).trim() : value;
}
function paymentFormOrigin() {
  // Online payment is off unless switched on (lib/server/payments/payfast.ts).
  if (envSetting('PAYFAST_ENABLED') !== 'true') return '';
  const mode = envSetting('PAYFAST_ENV').toLowerCase();
  if (mode !== 'sandbox' && mode !== 'live') return '';
  try {
    const origin = new URL(envSetting('PAYFAST_API_BASE') || PAYFAST_HOSTS[mode]).origin;
    // Sandbox and live never mix: the other environment's host is never allowed.
    return origin === PAYFAST_HOSTS[mode === 'live' ? 'sandbox' : 'live'] ? '' : origin;
  } catch {
    return '';
  }
}
const paymentOrigin = paymentFormOrigin();
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://connect.facebook.net blob:${development ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' https://www.facebook.com https://connect.facebook.net data: blob:${development ? ' ws: wss:' : ''}`,
  "worker-src 'self' blob:",
  // The store's map on the contact page (Google's embed) and the ordering tutorial's YouTube player
  // (privacy-enhanced domain).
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

// No page asks for the device's location (checkout takes a city and an address).
const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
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
      // The parcel tracking page is /track (added with order tracking); an older tracking address lands there.
      { source: '/track-order', destination: '/track', permanent: true },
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
