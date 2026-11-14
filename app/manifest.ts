import type { MetadataRoute } from 'next';
import { APP_BACKGROUND_COLOR, APP_NAME, APP_THEME_COLOR } from '@/lib/pwa';
import { SITE_CONFIG } from '@/lib/seo';

// The web app manifest (/manifest.webmanifest, linked from every page by Next): what makes the shop
// installable, and what the Android app (a Trusted Web Activity, docs/ANDROID_APP.md) is built from.
// The icons come from scripts/pwa/icons.ts, the screenshots from scripts/pwa/screenshots.ts.

type Manifest = MetadataRoute.Manifest & {
  /** Links to the shop open in the installed app (Chrome on desktop); not in Next's type yet. */
  handle_links: 'auto' | 'preferred' | 'not-preferred';
};

const screenshot = (file: string, label: string, form_factor: 'narrow' | 'wide') => ({
  src: `/screenshots/${file}`,
  sizes: form_factor === 'narrow' ? '1080x1920' : '1920x1080',
  type: 'image/jpeg',
  form_factor,
  label,
});

export default function manifest(): Manifest {
  return {
    id: '/',
    name: APP_NAME,
    short_name: APP_NAME,
    description: SITE_CONFIG.description,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    // Phones only: Android leaves tablets and Chromebooks free to turn.
    orientation: 'portrait',
    lang: 'en',
    dir: 'ltr',
    theme_color: APP_THEME_COLOR,
    background_color: APP_BACKGROUND_COLOR,
    categories: ['shopping'],
    prefer_related_applications: false,
    launch_handler: { client_mode: 'navigate-existing' },
    handle_links: 'preferred',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    screenshots: [
      screenshot('phone-home.jpg', `Shop stationery and school supplies from ${SITE_CONFIG.name}, Sahiwal`, 'narrow'),
      screenshot('phone-category.jpg', 'Browse a category, with prices and discounts', 'narrow'),
      screenshot('phone-product.jpg', 'Choose a single piece or a pack and add it to your cart', 'narrow'),
      screenshot('desktop-home.jpg', `The ${SITE_CONFIG.name} shop on a computer`, 'wide'),
      screenshot('desktop-products.jpg', 'All products, with prices and discounts', 'wide'),
    ],
    shortcuts: [
      {
        name: 'Shop all products',
        short_name: 'Shop',
        description: 'Browse every product and category',
        url: '/products',
        icons: [{ src: '/icons/shortcut-shop.png', sizes: '96x96', type: 'image/png' }],
      },
      {
        name: 'Your cart',
        short_name: 'Cart',
        url: '/cart',
        icons: [{ src: '/icons/shortcut-cart.png', sizes: '96x96', type: 'image/png' }],
      },
      {
        name: 'My orders',
        short_name: 'Orders',
        description: 'Track the orders you have placed',
        url: '/orders',
        icons: [{ src: '/icons/shortcut-orders.png', sizes: '96x96', type: 'image/png' }],
      },
    ],
  };
}
