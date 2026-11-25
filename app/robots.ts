import type { MetadataRoute } from 'next';
import { absoluteUrl, isIndexable, siteUrl } from '@/lib/site';

// robots.txt: the shop's public pages for crawlers, never the admin, the API, a customer's own
// pages or the app's offline page; a preview deployment is kept out of search engines entirely.

const PRIVATE_PATHS = [
  '/admin',
  '/api/',
  '/cart',
  '/wishlist',
  '/checkout',
  '/orders',
  '/order-confirmation',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/change-password',
  '/account',
  '/offline',
];

/**
 * AI search and assistant crawlers, welcomed by name so the shop can be found and cited in AI answers
 * (ChatGPT, Claude, Perplexity, Gemini, Apple Intelligence). A crawler follows only the most specific
 * group that names it, so theirs repeats the private paths.
 */
const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot-Extended',
];

export default function robots(): MetadataRoute.Robots {
  if (!isIndexable()) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: PRIVATE_PATHS },
      { userAgent: AI_CRAWLERS, allow: '/', disallow: PRIVATE_PATHS },
    ],
    sitemap: absoluteUrl('/sitemap.xml'),
    host: siteUrl(),
  };
}
