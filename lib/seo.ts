import type { Metadata } from 'next';
import { listingPrice, type ProductJson } from '@/lib/client/purchase';
import { formatCurrency } from '@/lib/currency';
import { FAQ_PATH } from '@/lib/faq';
import { isPlaceholderImage } from '@/lib/images';
import { BRAND } from '@/lib/brand';
import { absoluteUrl, isIndexable, siteUrl } from '@/lib/site';
import { STORE_CONTACT } from '@/lib/store-contact';

// Page metadata: titles, descriptions, canonical URLs, Open Graph / Twitter cards and robots, built on
// the site URL (NEXT_PUBLIC_SITE_URL).
// Structured data (JSON-LD) is in lib/seo-schema.ts.

export const SITE_CONFIG = {
  name: BRAND.name,
  shortName: BRAND.shortName,
  description: `Toys, stationery, school and office supplies and everyday essentials from ${BRAND.name} in Sahiwal. Order online or on WhatsApp, cash on delivery.`,
  /** 1200 × 630, for pages without a photo of their own. */
  ogImage: '/og-default-image.jpg',
  locale: 'en_PK',
} as const;

export interface SEOData {
  /** The page's title; " | BDH" (the short name) is added. */
  title?: string;
  /** A full title, as is (the home page). */
  absoluteTitle?: string;
  description?: string;
  /** The page's canonical path, e.g. "/products/blue-ball-pen". */
  path?: string;
  /** A photo for sharing (a product's); the default share image otherwise. */
  image?: string | null;
  imageAlt?: string;
  keywords?: string[];
  /** Keep the page out of search results (links on it are still followed). */
  noIndex?: boolean;
}

/** Text shortened to a meta description: whole words, at most `max` characters. */
export function metaDescription(text: string, max = 155): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).replace(/[\s,.;:–-]+$/, '')}…`;
}

function shareImage(image: string | null | undefined, alt: string): { url: string; width?: number; height?: number; alt: string } {
  if (!image || isPlaceholderImage(image)) return { url: absoluteUrl(SITE_CONFIG.ogImage), width: 1200, height: 630, alt };
  return { url: absoluteUrl(image), alt };
}

/** Metadata for a page (see SEOData). Outside production deployments, every page is noindex. */
export function generateMetadata(seo: SEOData = {}): Metadata {
  const title = seo.absoluteTitle ?? (seo.title ? `${seo.title} | ${SITE_CONFIG.shortName}` : SITE_CONFIG.name);
  const description = seo.description ?? SITE_CONFIG.description;
  const url = seo.path ? absoluteUrl(seo.path) : undefined;
  const image = shareImage(seo.image, seo.imageAlt ?? seo.title ?? SITE_CONFIG.name);
  const index = isIndexable() && !seo.noIndex;

  return {
    metadataBase: new URL(siteUrl()),
    title: { absolute: title },
    description,
    ...(seo.keywords && seo.keywords.length > 0 && { keywords: seo.keywords }),
    applicationName: SITE_CONFIG.shortName,
    ...(url && { alternates: { canonical: url } }),
    openGraph: {
      type: 'website',
      locale: SITE_CONFIG.locale,
      siteName: SITE_CONFIG.name,
      title,
      description,
      ...(url && { url }),
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image.url],
    },
    robots: index
      ? { index: true, follow: true, googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 } }
      : { index: false, follow: true, googleBot: { index: false, follow: true } },
    formatDetection: { email: false, address: false, telephone: false },
  };
}

/** A product as its page has it: the product API's JSON (prices, sizes, stock), its description and category. */
interface ProductForSEO extends Omit<ProductJson, 'price'> {
  price?: ProductJson['price'];
  description?: string | null;
  category?: string | null;
}

/** A product's page URL: its slug when it has one. */
export const productPath = (product: { id: number; slug?: string | null }) => `/products/${product.slug || product.id}`;

/** Shorter than this, a product's own description is a note ("Multi Color"), not a description. */
const DESCRIBED = 60;

/** A product's description for search results: its own text, or a sentence with its price and stock, then any short note. */
function productDescription(product: ProductForSEO): string {
  const own = product.description?.replace(/\s+/g, ' ').trim() ?? '';
  if (own.length >= DESCRIBED) return metaDescription(own);
  const { price, from } = listingPrice({ ...product, price: product.price ?? null });
  const priced = price > 0 ? ` ${from ? 'from' : 'for'} ${formatCurrency(price)}` : '';
  const availability = product.inStock === false ? 'Out of stock at the moment.' : 'Home delivery, cash on delivery.';
  return metaDescription([`Buy ${product.name}${priced} at ${BRAND.name}, Sahiwal. ${availability}`, own].filter(Boolean).join(' '));
}

/** SEO data of the public pages; private pages are `noIndex`. */
export const pageSEO = {
  home: (): SEOData => ({
    absoluteTitle: `Kids, Toys & Stationery Shop in Sahiwal | ${BRAND.name}`,
    description:
      'Kids, toys & stationery shop in Sahiwal: pens, notebooks, school, office and art supplies. Order online or on WhatsApp, home delivery, cash on delivery.',
    path: '/',
    keywords: ['stationery shop Sahiwal', 'toy shop Sahiwal', 'school supplies Sahiwal', 'office supplies', BRAND.name],
  }),

  products: (): SEOData => ({
    title: 'Buy Stationery Online in Sahiwal',
    description: `Shop stationery online in Sahiwal: school, office and art supplies and everyday essentials from ${BRAND.name}, with prices, sizes and packs.`,
    path: '/products',
  }),

  /** Product-list search results: useful to visitors, not an indexable page. */
  search: (term: string): SEOData => ({
    title: `Search: ${term}`,
    description: `Products matching “${term}” at ${BRAND.name}, Sahiwal.`,
    path: '/products',
    noIndex: true,
  }),

  category: (category: { name: string; description?: string | null; image?: string | null }, path: string): SEOData => ({
    title: `${category.name} in Sahiwal: Prices & Delivery`,
    description: metaDescription(
      category.description?.trim()
        ? `${category.description.trim()} Shop ${category.name.toLowerCase()} at ${BRAND.name}, Sahiwal, cash on delivery.`
        : `Shop ${category.name.toLowerCase()} at ${BRAND.name}, Sahiwal. See prices and stock online, order on the site or on WhatsApp, cash on delivery.`,
    ),
    path,
    image: category.image,
    imageAlt: category.name,
  }),

  /** Every category, as tiles (the home page's "View all"). */
  categories: (): SEOData => ({
    title: 'All Stationery Categories in Sahiwal',
    description: `Every category at ${BRAND.name}, Sahiwal: school, office and art supplies and everyday essentials. Pick one to see prices and stock, cash on delivery.`,
    path: '/categories',
  }),

  /** Every brand the shop sells (added after the port). */
  brands: (): SEOData => ({
    title: 'Stationery Brands in Sahiwal',
    description: `Shop by brand at ${BRAND.name}, Sahiwal: each brand's pens, notebooks, art and school supplies by category, cash on delivery.`,
    path: '/brands',
  }),

  /** A brand's page: its products by category. */
  brand: (brand: { name: string; description?: string | null }, path: string): SEOData => ({
    title: `${brand.name} Products in Sahiwal: Prices & Delivery`,
    description: metaDescription(
      brand.description?.trim()
        ? `${brand.description.trim()} Shop ${brand.name} at ${BRAND.name}, Sahiwal, cash on delivery.`
        : `Shop ${brand.name} products at ${BRAND.name}, Sahiwal, by category. See prices and stock online, order on the site or on WhatsApp, cash on delivery.`,
    ),
    path,
  }),

  /** The name first, as people search it; the price and stock in the description when the product has no text of its own. */
  product: (product: ProductForSEO): SEOData => ({
    title: `${product.name} – Price in Sahiwal`,
    description: productDescription(product),
    path: productPath(product),
    image: product.image,
    imageAlt: product.name,
  }),

  contact: (): SEOData => ({
    title: 'Contact, Address & Shop Timings in Sahiwal',
    description: `${BRAND.name}, ${STORE_CONTACT.shortAddress}: address, shop timings, map and directions. Call or WhatsApp ${STORE_CONTACT.phoneDisplay}.`,
    path: '/contact',
  }),

  howToOrder: (): SEOData => ({
    title: 'How to Place an Order Online in Sahiwal',
    description: `Watch how to order stationery online from ${BRAND.name}, Sahiwal: add products to your cart, pin your delivery location and pay cash on delivery.`,
    path: '/how-to-order',
  }),

  track: (): SEOData => ({
    title: 'Track Your Order',
    description: `Track your ${BRAND.name} parcel: enter your tracking number, or your order number and phone number, to see where it is.`,
    path: '/track',
  }),

  faq: (): SEOData => ({
    title: 'FAQ: Buying Stationery in Sahiwal',
    description: `Buying stationery in Sahiwal from ${BRAND.name}: delivery times and charges, cash on delivery, WhatsApp orders, shop timings and returns.`,
    path: FAQ_PATH,
  }),

  returnPolicy: (): SEOData => ({
    title: 'Return & Refund Policy',
    description: `Return items to ${BRAND.name}, Sahiwal within 14 days: unused, in the original packaging, with your order number or receipt. Exchange, or a refund the way you paid within 7 working days.`,
    path: '/return-policy',
  }),

  shippingPolicy: (): SEOData => ({
    title: 'Shipping & Delivery Policy',
    description: `Where ${BRAND.name} delivers in Sahiwal, how fast, the delivery charges, the minimum order, cash on delivery and what to do if an item arrives damaged.`,
    path: '/shipping-policy',
  }),

  terms: (): SEOData => ({
    title: 'Terms & Conditions',
    description: `The terms of buying from ${BRAND.name}, Sahiwal online: orders, prices in PKR, cash on delivery and online payment, delivery, cancelling, returns and refunds.`,
    path: '/terms',
  }),

  privacyPolicy: (): SEOData => ({
    title: 'Privacy Policy',
    description: `What ${BRAND.name}, Sahiwal collects when you order on its website or app, why, who it is shared with, how to close your account and how to ask us to see your details.`,
    path: '/privacy-policy',
  }),

  // Private pages: titled for the browser tab, kept out of search results.
  cart: (): SEOData => ({ title: 'Your Cart', path: '/cart', noIndex: true }),
  wishlist: (): SEOData => ({ title: 'Your Wishlist', path: '/wishlist', noIndex: true }),
  checkout: (): SEOData => ({ title: 'Checkout', path: '/checkout', noIndex: true }),
  orders: (): SEOData => ({ title: 'Your Orders', path: '/orders', noIndex: true }),
  orderConfirmation: (): SEOData => ({ title: 'Order Confirmed', noIndex: true }),
  paymentResult: (): SEOData => ({ title: 'Payment', noIndex: true }),
  login: (): SEOData => ({ title: 'Log In', path: '/login', noIndex: true }),
  register: (): SEOData => ({ title: 'Create an Account', path: '/register', noIndex: true }),
  forgotPassword: (): SEOData => ({ title: 'Forgot Password', path: '/forgot-password', noIndex: true }),
  resetPassword: (): SEOData => ({ title: 'Reset Password', path: '/reset-password', noIndex: true }),
  changePassword: (): SEOData => ({ title: 'Change Password', path: '/change-password', noIndex: true }),
  accountDelete: (): SEOData => ({ title: 'Delete Your Account', path: '/account/delete', noIndex: true }),
  notFound: (): SEOData => ({ title: 'Page Not Found', noIndex: true }),
};
