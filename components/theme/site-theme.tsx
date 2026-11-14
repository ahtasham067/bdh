'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { ThemeProvider } from '@/components/theme-provider';
import { isThemeLocked, THEME_STORAGE_KEY } from '@/lib/theme';

/**
 * Light, dark or the device's setting (the default). next-themes puts the `dark` class on <html>
 * before the page paints, so there's no flash of the wrong theme.
 *
 * That inline script runs from the server's HTML. Where the browser renders the layout itself (the
 * not-found page of a missing product or category), it couldn't run and React warns about it, so
 * in the browser it is marked as data (next-themes hydrates it with suppressHydrationWarning).
 */
const scriptProps = { type: typeof window === 'undefined' ? undefined : 'application/json' };

export function SiteTheme({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey={THEME_STORAGE_KEY}
      forcedTheme={isThemeLocked(pathname) ? 'light' : undefined}
      scriptProps={scriptProps}
    >
      {children}
    </ThemeProvider>
  );
}
