import { faqText, type FaqEntry } from '@/lib/faq';
import { galleryUrls } from '@/lib/product-images';
import { offersOf, variantsOf, type ProductJson } from '@/lib/client/purchase';
import { RETURN_POLICY_PATH, RETURN_WINDOW_DAYS } from '@/lib/return-policy';
import { SITE_CONFIG, productPath } from '@/lib/seo';
import { absoluteUrl, siteUrl } from '@/lib/site';
import { outletLine, STORE_CONTACT, STORE_PIN } from '@/lib/store-contact';
import { DEFAULT_STORE_HOURS, openingHoursSpecification, type StoreHours } from '@/lib/store-hours';

// JSON-LD structured data (schema.org), rendered by components/seo/json-ld.tsx. Only facts the site
// really has: a photo only when there is one, a price only when the product has one.

type Schema = Record<string, unknown>;

const STORE_ID = () => `${siteUrl()}/#store`;

/**
 * The store (a LocalBusiness) at its address in Sahiwal, with its phone, map position, opening hours,
 * the area it serves, its Google Maps listing and return policy (the owner's terms on /return-policy:
 * 14 days, brought back to the shop; no return fees are stated because none were set). The other
 * name is the short one people use.
 */
export function storeSchema(hours: StoreHours = DEFAULT_STORE_HOURS): Schema {
  const telephone = STORE_CONTACT.phoneHref.replace(/^tel:/, '');
  const postal = (streetAddress: string) => ({
    '@type': 'PostalAddress',
    streetAddress,
    addressLocality: 'Sahiwal',
    addressRegion: 'Punjab',
    postalCode: '57000',
    addressCountry: 'PK',
  });
  return {
    '@context': 'https://schema.org',
    '@type': 'Store',
    '@id': STORE_ID(),
    name: SITE_CONFIG.name,
    alternateName: [SITE_CONFIG.shortName],
    url: absoluteUrl('/'),
    image: absoluteUrl(SITE_CONFIG.ogImage),
    logo: absoluteUrl('/apple-icon.png'),
    description: SITE_CONFIG.description,
    telephone,
    email: STORE_CONTACT.email,
    // The first outlet's address; every outlet is a department below (lib/store-contact.ts).
    address: postal(STORE_CONTACT.outlets[0].area),
    geo: { '@type': 'GeoCoordinates', latitude: STORE_PIN.lat, longitude: STORE_PIN.lng },
    hasMap: STORE_CONTACT.directionsUrl,
    department: STORE_CONTACT.outlets.map((outlet) => ({
      '@type': 'Store',
      name: `${SITE_CONFIG.name}, ${outletLine(outlet)}`,
      address: postal(outlet.area),
      telephone,
      hasMap: outlet.mapsUrl,
    })),
    sameAs: [STORE_CONTACT.mapsUrl],
    // Pickup and the shop in Sahiwal; delivery by courier anywhere in Pakistan.
    areaServed: [
      { '@type': 'City', name: 'Sahiwal' },
      { '@type': 'Country', name: 'Pakistan' },
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      telephone,
      email: STORE_CONTACT.email,
      contactType: 'customer service',
      areaServed: 'PK',
      availableLanguage: ['English', 'Urdu'],
    },
    openingHoursSpecification: openingHoursSpecification(hours),
    currenciesAccepted: 'PKR',
    paymentAccepted: 'Cash, Easypaisa, JazzCash',
    priceRange: '₨',
    hasMerchantReturnPolicy: {
      '@type': 'MerchantReturnPolicy',
      applicableCountry: 'PK',
      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
      merchantReturnDays: RETURN_WINDOW_DAYS,
      returnMethod: 'https://schema.org/ReturnInStore',
      refundType: 'https://schema.org/FullRefund',
      merchantReturnLink: absoluteUrl(RETURN_POLICY_PATH),
    },
  };
}

/** The website, with its product search (the product list's `?search=`). */
export function websiteSchema(): Schema {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_CONFIG.name,
    alternateName: SITE_CONFIG.shortName,
    url: absoluteUrl('/'),
    publisher: { '@id': STORE_ID() },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${absoluteUrl('/products')}?search={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

/** Home › … › the page, each step a link. */
export function breadcrumbSchema(steps: { name: string; path: string }[]): Schema {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: steps.map((step, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: step.name,
      item: absoluteUrl(step.path),
    })),
  };
}

interface ProductForSchema extends ProductJson {
  description?: string | null;
  category?: string | null;
  /** Only on products that have one (added after the port). */
  brand?: { name: string } | null;
  /** Its pictures when it has several, cover first (lib/product-images.ts). */
  images?: readonly { id: number; url: string; isCover: boolean }[] | null;
}

/**
 * A product and its offer: one price (Offer), or the lowest to highest of its sizes and packs
 * (AggregateOffer), in PKR, with its availability. Null when the product has no price to state.
 */
export function productSchema(product: ProductForSchema): Schema | null {
  const prices = variantsOf(product)
    .flatMap((variant) => offersOf(variant).map((offer) => offer.price))
    .filter((price) => price > 0);
  if (prices.length === 0) return null;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const url = absoluteUrl(productPath(product));
  const availability = `https://schema.org/${product.inStock === false ? 'OutOfStock' : 'InStock'}`;
  // The seller by name too: the store's own entity (its @id) is described on the home and contact pages only.
  const seller = { '@type': 'Store', '@id': STORE_ID(), name: SITE_CONFIG.name };
  const common = { priceCurrency: 'PKR', availability, url, itemCondition: 'https://schema.org/NewCondition', seller };
  const description = product.description?.replace(/\s+/g, ' ').trim();
  // Every picture, the cover first; one picture stays a single address.
  const images = galleryUrls(product).map((image) => absoluteUrl(image));
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    url,
    ...(description && { description }),
    ...(images.length > 0 && { image: images.length === 1 ? images[0] : images }),
    ...(product.category && { category: product.category }),
    ...(product.brand?.name && { brand: { '@type': 'Brand', name: product.brand.name } }),
    offers:
      low === high
        ? { '@type': 'Offer', price: low.toFixed(2), ...common }
        : { '@type': 'AggregateOffer', lowPrice: low.toFixed(2), highPrice: high.toFixed(2), offerCount: prices.length, ...common },
  };
}

/** A page listing products (a brand's): a CollectionPage whose main entity is the list of their pages. */
export function collectionSchema({ name, path, items }: { name: string; path: string; items: { id: number; slug?: string | null; name: string }[] }): Schema {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    url: absoluteUrl(path),
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: items.length,
      itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, url: absoluteUrl(productPath(item)), name: item.name })),
    },
  };
}

/**
 * The FAQ page's questions and answers (FAQPage), about the store. Each answer is the text the page
 * shows, word for word, as search engines require.
 */
export function faqSchema(entries: FaqEntry[]): Schema {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    about: { '@type': 'Store', '@id': STORE_ID(), name: SITE_CONFIG.name },
    mainEntity: entries.map((entry) => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: { '@type': 'Answer', text: faqText(entry) },
    })),
  };
}

/** JSON for a <script type="application/ld+json">: "<" escaped, so no text can close the tag. */
export function jsonLd(schema: Schema | Schema[]): string {
  return JSON.stringify(schema).replace(/</g, '\\u003c');
}
