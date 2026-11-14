import React, { Suspense } from "react"
import type { Metadata, Viewport } from 'next'
import { Analytics } from '@vercel/analytics/next'
import { SpeedInsights } from '@vercel/speed-insights/next'
import { MetaPixel } from '@/components/analytics/meta-pixel'
import { inkFontVariables } from '@/components/ink/fonts'
import { ServiceWorker } from '@/components/pwa/service-worker'
import { SiteTheme } from '@/components/theme/site-theme'
import { META_PIXEL_ID } from '@/lib/meta-pixel'
import { SITE_CONFIG } from '@/lib/seo'
import { isIndexable, siteUrl } from '@/lib/site'
import './globals.css'

// Defaults for every page. Each page sets its own title, description and canonical URL (lib/seo.ts);
// none is set here, so no page claims another's canonical.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: SITE_CONFIG.name,
  description: SITE_CONFIG.description,
  applicationName: SITE_CONFIG.shortName,
  appleWebApp: { title: SITE_CONFIG.shortName, statusBarStyle: 'default', capable: true },
  formatDetection: { email: false, address: false, telephone: false },
  robots: isIndexable() ? { index: true, follow: true } : { index: false, follow: true },
}

export const viewport: Viewport = {
  // The browser bar in the blue of the storefront's top bar (--color-pastel-blue, app/theme-pastel.css),
  // deeper at night. The admin keeps its deep emerald (app/admin/layout.tsx).
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#2F4A9E' },
    { media: '(prefers-color-scheme: dark)', color: '#0D1231' },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className={inkFontVariables} suppressHydrationWarning>
      <head>
        <meta name="msapplication-TileColor" content="#2F4A9E" />

        {/* Favicon and app icons: the logo mark. `?v=5` makes browsers drop the icons they cached before it.
            The web app manifest is app/manifest.ts, which Next links itself. */}
        <link rel="icon" href="/favicon.ico?v=5" sizes="48x48" />
        <link rel="icon" type="image/svg+xml" href="/icon.svg?v=5" />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=5" />
        <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png?v=5" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=5" />
        <link rel="mask-icon" href="/safari-pinned-tab.svg?v=5" color="#1E2A78" />
      </head>
      <body className="bg-paper font-ink text-[15px] leading-[normal] text-ink antialiased" suppressHydrationWarning>
        <SiteTheme>{children}</SiteTheme>
        {/* The installable app's service worker (public/sw.js), production builds only. */}
        <ServiceWorker />
        {/* The Meta Pixel (lib/meta-pixel.ts), only with NEXT_PUBLIC_META_PIXEL_ID set. It reads the
            address's query, hence its own Suspense boundary. */}
        {META_PIXEL_ID && (
          <Suspense fallback={null}>
            <MetaPixel />
          </Suspense>
        )}
        {/* Only on Vercel (VERCEL=1 at build and run time), where /_vercel serves their scripts: elsewhere
            (next dev, the local production build) the script fails to load, an error in the console. */}
        {process.env.VERCEL && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </body>
    </html>
  )
}
