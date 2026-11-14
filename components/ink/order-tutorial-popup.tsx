'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { inkButton } from '@/components/ink/button';
import { ORDER_TUTORIAL_PATH, ORDER_TUTORIAL_SEEN_KEY, orderTutorialVideoId } from '@/lib/order-tutorial';

/** Lets the page paint (and the visitor see where they landed) before the popup opens. */
const OPEN_DELAY_MS = 1000;

/** Pages for browsing the shop. The popup never interrupts the cart, checkout, an account page or the tutorial itself. */
const isBrowsingPage = (path: string) =>
  path === '/' || path === '/contact' || path === '/products' || path.startsWith('/products/') || path.startsWith('/categories/');

/** Whether the popup was shown in this browser before; storage we can't read counts as yes. */
function shownBefore(): boolean {
  try {
    return localStorage.getItem(ORDER_TUTORIAL_SEEN_KEY) !== null;
  } catch {
    return true;
  }
}

/** Remembers the popup was shown; false when the browser won't store it. */
function rememberShown(): boolean {
  try {
    localStorage.setItem(ORDER_TUTORIAL_SEEN_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/**
 * "New here?": a first-time visitor is pointed once to the ordering tutorial (/how-to-order). It is
 * remembered in localStorage as it opens, so closing it, watching the video, reloading or moving to
 * another page never brings it back. A browser that won't store that never sees it, rather than
 * seeing it on every page. Hidden while no tutorial video is set (lib/order-tutorial.ts).
 */
export function OrderTutorialPopup() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!orderTutorialVideoId() || !pathname || !isBrowsingPage(pathname) || shownBefore()) return;
    const timer = window.setTimeout(() => {
      // Never on top of another dialog (a quick-add opened meanwhile): the next page tries again.
      if (document.querySelector('[role="dialog"]')) return;
      if (rememberShown()) setOpen(true);
    }, OPEN_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader className="items-center gap-3 sm:items-start">
          <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-tint-brand text-brand-strong">
            <Play size={22} fill="currentColor" />
          </span>
          <DialogTitle className="text-[20px]">New Here? Learn How to Place an Order!</DialogTitle>
          <DialogDescription>
            Our short video shows how to browse products, add items to your cart, select your delivery location and place your
            order.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2.5 sm:flex-row-reverse sm:justify-start">
          <DialogClose asChild>
            <Link href={ORDER_TUTORIAL_PATH} className={inkButton({ tone: 'solid', size: 'md', className: 'w-full sm:w-auto' })}>
              <Play size={18} fill="currentColor" aria-hidden="true" />
              Watch Tutorial
            </Link>
          </DialogClose>
          <DialogClose className={inkButton({ tone: 'outline', size: 'md', className: 'w-full sm:w-auto' })}>Not now</DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
