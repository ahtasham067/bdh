'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { inkButton } from '@/components/ink/button';
import { useOrdering } from '@/hooks/use-ordering';
import { closedMessage } from '@/lib/delivery-slots';

// On a day off (Store → Days off), every storefront page says once, under the header, that the shop
// takes no orders today; browsing stays open. OK hides it for the rest of that day (remembered in
// localStorage), so it doesn't come back on every page. The cart and checkout say it themselves.

export const CLOSURE_NOTICE_KEY = 'closureNoticeSeen';

const ORDER_PAGES = ['/cart', '/checkout'];

function seenOn(date: string): boolean {
  try {
    return localStorage.getItem(CLOSURE_NOTICE_KEY) === date;
  } catch {
    return false;
  }
}

export function ClosureNotice() {
  const pathname = usePathname() ?? '';
  const { status } = useOrdering();
  // The status arrives after the page mounts (never in the server's HTML), so localStorage is read then.
  const [dismissed, setDismissed] = useState<string | null>(null);

  if (!status || status.open || ORDER_PAGES.includes(pathname)) return null;
  if (dismissed === status.today || seenOn(status.today)) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(CLOSURE_NOTICE_KEY, status.today);
    } catch {
      // Storage blocked: hidden until the next page.
    }
    setDismissed(status.today);
  };

  return (
    <div role="status" aria-label="The shop is closed today" className="border-b border-tint-amber-line bg-tint-amber">
      <div className="ink-container flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 text-[15px] leading-[1.5] text-ink">
          <AlertTriangle size={20} aria-hidden="true" className="mt-px shrink-0 text-tint-amber-ink" />
          <p>
            <span className="font-bold">The shop is closed today.</span> {closedMessage(status)} You can still browse the shop.
          </p>
        </div>
        <button type="button" onClick={dismiss} className={inkButton({ tone: 'control', size: 'card', className: 'self-start sm:self-center' })}>
          OK
        </button>
      </div>
    </div>
  );
}
