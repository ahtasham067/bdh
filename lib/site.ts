// The site's public address, for links in emails, canonical URLs, the sitemap and robots.txt.
// NEXT_PUBLIC_SITE_URL (https://www.example.com in production); on Vercel without it, the
// production domain Vercel reports; locally http://localhost:3000.

const LOCAL_URL = 'http://localhost:3000';

const trimSlashes = (url: string) => url.trim().replace(/\/+$/, '');

export function siteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured?.trim()) return trimSlashes(configured);
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel?.trim()) return `https://${trimSlashes(vercel)}`;
  return LOCAL_URL;
}

/** `path` on the site, absolute: "/products/pen" → "https://www.example.com/products/pen". */
export function absoluteUrl(path = '/'): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${siteUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Whether search engines may index this deployment: Vercel's production deployment, or a server
 * outside Vercel (the local production build). Vercel preview and development deployments are not.
 */
export function isIndexable(): boolean {
  const vercelEnv = process.env.VERCEL_ENV;
  return vercelEnv === undefined || vercelEnv === 'production';
}
