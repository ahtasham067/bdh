import { FAQ_PATH, faqEntries, faqText, type FaqSettings } from '@/lib/faq';
import { BRANDS_PATH, brandPath } from '@/lib/brands';
import { CATEGORIES_PATH, categoryPath } from '@/lib/categories';
import { ORDER_TUTORIAL_PATH } from '@/lib/order-tutorial';
import { PRIVACY_POLICY_PATH } from '@/lib/privacy-policy';
import { RETURN_POLICY_PATH } from '@/lib/return-policy';
import { SHIPPING_POLICY_PATH } from '@/lib/shipping-policy';
import { SITE_CONFIG } from '@/lib/seo';
import { absoluteUrl, siteUrl } from '@/lib/site';
import { outletLine, STORE_CONTACT } from '@/lib/store-contact';
import { TERMS_PATH } from '@/lib/terms';
import { DEFAULT_STORE_HOURS, hoursNote, hoursRows } from '@/lib/store-hours';

// /llms.txt (llmstxt.org): the shop in a few lines for AI assistants, then links to its key pages.
// Built per request (app/llms.txt/route.ts) from the same facts as the FAQ page, so the delivery
// rule, minimum order and categories follow what the admin sets.

interface LlmsTxtFacts {
  categories?: { name: string; description?: string | null }[] | null;
  /** The brands with products on sale. */
  brands?: { name: string; slug: string; productCount?: number }[] | null;
  settings?: FaqSettings | null;
}

/** One line of a category's description: its first sentence, at most 160 characters. */
function oneLine(text: string | null | undefined): string | null {
  const clean = text?.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const sentence = clean.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? clean;
  return sentence.length > 160 ? `${sentence.slice(0, 159).trimEnd()}…` : sentence;
}

export function llmsTxt({ categories, brands, settings }: LlmsTxtFacts = {}): string {
  const entries = faqEntries({ settings });
  const faq = Object.fromEntries(entries.map((entry) => [entry.id, faqText(entry)]));
  const area = entries.find((entry) => entry.id === 'delivery-area')?.answer;
  const onSale = (brands ?? []).filter((brand) => (brand.productCount ?? 1) > 0);
  const site = new URL(siteUrl()).host.replace(/^www\./, '');
  const storeHours = settings?.storeHours ?? DEFAULT_STORE_HOURS;
  const hours = hoursRows(storeHours)
    .map(({ label, value }) => `${label} ${value}`)
    .join('; ');
  const note = hoursNote(storeHours);
  const link = (label: string, path: string, note?: string) => `- [${label}](${absoluteUrl(path)})${note ? `: ${note}` : ''}`;

  return [
    `# ${SITE_CONFIG.name}`,
    '',
    `> Toys, stationery, school, office and art supplies and everyday essentials from a neighbourhood shop in Sahiwal, Punjab, Pakistan. Order online at ${site} or on WhatsApp; delivery all over Pakistan by courier, or pickup in Sahiwal; cash on delivery.`,
    '',
    '## Key facts',
    '',
    `- Outlets: ${STORE_CONTACT.outlets.map(outletLine).join('; ')} (all in Sahiwal, Punjab, Pakistan)`,
    `- Phone and WhatsApp: ${STORE_CONTACT.phoneDisplay}`,
    `- Email: ${STORE_CONTACT.email}`,
    `- Shop timings: ${hours}.${note ? ` ${note}` : ''}`,
    `- Delivery: ${faq['delivery-speed']} ${area} ${faq['delivery-charge']}`,
    `- Minimum order: ${faq['minimum-order']}`,
    `- Payment: ${faq.payment}`,
    `- Returns: ${faq.returns}`,
    '- Prices are in Pakistani rupees (PKR). No account is needed to order.',
    `- Google Maps: ${STORE_CONTACT.mapsUrl}`,
    '',
    '## Shop',
    '',
    link('All products', '/products', 'every product with its price, sizes, packs and stock'),
    ...((categories ?? []).length > 0 ? [link('All categories', CATEGORIES_PATH, 'every category the shop sells')] : []),
    ...(categories ?? []).map((category) => link(category.name, categoryPath(category.name), oneLine(category.description) ?? undefined)),
    ...(onSale.length > 0
      ? [link('Brands', BRANDS_PATH, 'every brand, with its products by category'), ...onSale.map((brand) => link(brand.name, brandPath(brand.slug)))]
      : []),
    '',
    '## Help',
    '',
    link('FAQ', FAQ_PATH, 'answers on buying stationery in Sahiwal: delivery, charges, payment, shop timings and returns'),
    link('How to order', ORDER_TUTORIAL_PATH, 'a short video on ordering online'),
    link('Contact and shop timings', '/contact', 'address, map, phone, WhatsApp and a contact form'),
    link('Shipping policy', SHIPPING_POLICY_PATH, 'where the shop delivers, how fast, and the delivery charges'),
    link('Return and refund policy', RETURN_POLICY_PATH, 'what can be returned, how, and how refunds are made'),
    '',
    '## Optional',
    '',
    link('Privacy policy', PRIVACY_POLICY_PATH),
    link('Terms and conditions', TERMS_PATH),
    link('Sitemap', '/sitemap.xml', 'every category and product page'),
    '',
  ].join('\n');
}
