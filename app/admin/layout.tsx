import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { BRAND } from '@/lib/brand';

// The admin is never indexed or followed by search engines (robots.txt disallows /admin as well).
export const metadata: Metadata = {
  title: { default: `Admin | ${BRAND.name}`, template: '%s | Admin' },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
