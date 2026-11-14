import { offlinePageHtml } from '@/lib/offline-page';

// /offline: the page the service worker (public/sw.js) keeps on the phone and shows when a page
// can't load. Built once at build time; kept out of search results.
export const dynamic = 'force-static';

export function GET() {
  return new Response(offlinePageHtml(), {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex' },
  });
}
