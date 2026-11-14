'use client';

import Script from 'next/script';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { trackPixel } from '@/lib/client/meta-pixel';
import { contactMethod, isAdminPath, META_PIXEL_ID } from '@/lib/meta-pixel';

/**
 * The Meta Pixel's base code, once for the whole site (app/layout.tsx): Meta's script, a PageView for
 * every page shown (the first, and each change of address in the browser), and Contact for a tap on
 * any WhatsApp or phone link. Nothing on admin pages, and nothing at all without a Pixel ID.
 */
export function MetaPixel() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const tracked = META_PIXEL_ID !== '' && !isAdminPath(pathname);
  const url = query ? `${pathname}?${query}` : pathname;
  // The address PageView was last sent for: once per page shown, however often the effect runs.
  const viewed = useRef<string | null>(null);

  useEffect(() => {
    if (!tracked || viewed.current === url) return;
    viewed.current = url;
    trackPixel('PageView');
  }, [tracked, url]);

  // One listener for every WhatsApp and phone link of the site (header, footer, product page, checkout…).
  useEffect(() => {
    if (!tracked) return;
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      const method = link ? contactMethod(link.getAttribute('href')) : null;
      if (method) trackPixel('Contact', { method });
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [tracked]);

  if (!tracked) return null;
  // Loaded once the page has finished loading (`lazyOnload`): Meta's script blocked a phone's main
  // thread for over a second while the page started (Lighthouse, 2026-11-02). Nothing is lost: until
  // it arrives, `fbq` queues every event (lib/client/meta-pixel.ts) and the script sends them.
  return <Script id="meta-pixel" src="https://connect.facebook.net/en_US/fbevents.js" strategy="lazyOnload" />;
}
