import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { BRAND } from '@/lib/brand';

// The admin is never indexed or followed by search engines (robots.txt disallows /admin as well).
export const metadata: Metadata = {
  title: { default: `Admin | ${BRAND.name}`, template: '%s | Admin' },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

// The admin is always light (lib/theme.ts) and Emerald & Mint: the browser bar in its deep emerald.
export const viewport: Viewport = { themeColor: '#064E3B' };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
