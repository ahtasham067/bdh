'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { AnnouncementBar } from '@/components/ink/announcement-bar';
import { ClosureNotice } from '@/components/ink/closure-notice';
import { InkFooter } from '@/components/ink/footer';
import { CategoryNav, InkHeader } from '@/components/ink/header';
import { OrderTutorialPopup } from '@/components/ink/order-tutorial-popup';
import { cn } from '@/lib/utils';

interface StoreShellProps {
  children: ReactNode;
  /** Category names for the header's search scope, the category row and the footer; fetched when not given. */
  categories?: string[];
  mainClassName?: string;
}

/**
 * The storefront frame shared by every customer page: utility bar, header, category row, the notice
 * of a day off, `<main>`, footer, and the first-visit popup about the ordering tutorial. It wears the
 * pastel skin (`data-skin="pastel"`, app/theme-pastel.css), which recolours the whole document while
 * it is on the page; the admin, which never renders it, keeps Emerald & Mint.
 */
export function StoreShell({ children, categories, mainClassName }: StoreShellProps) {
  const [fetched, setFetched] = useState<string[]>([]);

  useEffect(() => {
    if (categories) return;
    let cancelled = false;
    fetch('/api/categories')
      .then((response) => (response.ok ? response.json() : []))
      .then((data: unknown) => {
        if (!cancelled && Array.isArray(data)) setFetched(data.map((category: { name: string }) => category.name));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [categories]);

  const names = categories ?? fetched;
  return (
    <div data-skin="pastel" className="flex min-h-screen flex-col bg-paper">
      <AnnouncementBar />
      <InkHeader categories={names} />
      <CategoryNav categories={names} />
      <ClosureNotice />
      <main className={cn('flex-1', mainClassName)}>{children}</main>
      <InkFooter categories={names} />
      <OrderTutorialPopup />
    </div>
  );
}

/** A centered message for loading and not-found states inside the shell. */
export function ShellMessage({ children }: { children: ReactNode }) {
  return <div className="ink-container flex min-h-[40vh] items-center justify-center py-16 text-center text-[17px] text-ink-muted">{children}</div>;
}
