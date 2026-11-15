import { BRAND } from '@/lib/brand';
import { formatCurrency } from '@/lib/currency';
import { ORDER_TUTORIAL_PATH } from '@/lib/order-tutorial';
import { RETURN_POLICY_PATH, RETURN_WINDOW_DAYS } from '@/lib/return-policy';
import { siteUrl } from '@/lib/site';
import { STORE_CONTACT } from '@/lib/store-contact';
import { DEFAULT_STORE_HOURS, hoursNote, hoursRows, type StoreHours } from '@/lib/store-hours';

// The /faq page: questions people ask about buying stationery in Sahiwal, each answered directly in
// its first line or two (what search engines and AI assistants quote), then any detail. Only facts
// the site really has: the store's contact details and hours (lib/store-contact.ts), the return policy
// the owner confirmed, and the delivery rule, minimum order and order cutoff the admin sets (read per
// request, so the answers change with the settings). The page's FAQPage JSON-LD uses the same text.

export const FAQ_PATH = '/faq';

export interface FaqEntry {
  id: string;
  question: string;
  /** The direct answer: one or two sentences. */
  answer: string;
  /** Detail after the answer, shown and marked up with it. */
  more?: string;
  link?: { href: string; label: string; external?: boolean };
}

/** The admin's delivery rule and minimum order (GET /settings); null when they couldn't be loaded. */
export interface FaqSettings {
  deliveryPricing: 'flat' | 'distance' | 'zones';
  deliveryCharge: number;
  freeDeliveryThreshold: number;
  deliveryRatePerKm: number | null;
  deliveryMinCharge: number | null;
  deliveryMaxKm: number | null;
  minimumOrderAmount: number;
  /** The opening hours the admin set (Store → Store hours); the defaults when not given. */
  storeHours?: StoreHours;
  /** City zones: the charges within the city (Sahiwal) and anywhere else in Pakistan. */
  withinCityCharge?: number | null;
  outsideCityCharge?: number | null;
  /** Urgent delivery in the city, at a chosen time, and its charge. */
  urgentEnabled?: boolean;
  urgentCharge?: number | null;
  /** Online payment at checkout (PayFast: card or bank account, Easypaisa, JazzCash) is set up. */
  onlinePayments?: boolean;
}

/** How customers can pay: cash on delivery, and online too while the shop has PayFast set up. */
function payment(settings: FaqSettings | null | undefined): Pick<FaqEntry, 'answer' | 'more'> {
  if (settings?.onlinePayments) {
    return {
      answer: 'Yes. Pay cash on delivery, or pay online at checkout with a bank card or bank account, Easypaisa or JazzCash.',
      more: 'Online payments go through PayFast’s secure page: your card and wallet details are never entered on our site.',
    };
  }
  return {
    answer: 'Yes. Online orders are cash on delivery: you pay when your order arrives.',
    more: 'For WhatsApp and phone orders, and in the shop, you can also pay with Easypaisa or JazzCash.',
  };
}

/** Whether city zones have both charges (delivery across Pakistan). */
const zonesSet = (settings: FaqSettings | null | undefined): settings is FaqSettings & { withinCityCharge: number; outsideCityCharge: number } =>
  settings?.deliveryPricing === 'zones' && typeof settings.withinCityCharge === 'number' && typeof settings.outsideCityCharge === 'number';

/** Whether urgent delivery is offered, with its charge. */
const urgentSet = (settings: FaqSettings | null | undefined): settings is FaqSettings & { urgentCharge: number } =>
  settings?.urgentEnabled === true && typeof settings.urgentCharge === 'number';

/** "How fast": normal delivery within 7 days; urgent delivery in Sahiwal when offered. */
function deliverySpeed(settings: FaqSettings | null | undefined): Pick<FaqEntry, 'answer' | 'more'> {
  const answer = `Normal delivery arrives within 7 days${zonesSet(settings) ? ', anywhere in Pakistan' : ''}.`;
  if (urgentSet(settings)) {
    return {
      answer,
      more: `Need it sooner in Sahiwal? Choose urgent delivery (${formatCurrency(settings.urgentCharge)}) and a delivery time at checkout, today or on the next open day.`,
    };
  }
  return { answer, more: 'You can also pick up your order from one of our outlets.' };
}

export interface FaqFacts {
  settings?: FaqSettings | null;
  /** Minutes before a delivery time starts when it stops taking orders (GET /ordering). */
  leadMinutes?: number | null;
  /** The live category names. */
  categories?: string[] | null;
}

const positive = (value: number | null | undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** "example.com": the site's address as people type it. */
const siteName = () => new URL(siteUrl()).host.replace(/^www\./, '');

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

/** "Three outlets in Sahiwal: Outlet 1 in Urdu Bazaar, …": the outlets (lib/store-contact.ts) in a sentence. */
function outletsSentence(): string {
  const outlets = STORE_CONTACT.outlets.map((outlet) => `${outlet.name} in ${outlet.area}`);
  const list = outlets.length > 1 ? `${outlets.slice(0, -1).join(', ')} and ${outlets[outlets.length - 1]}` : outlets.join('');
  return `${COUNT_WORDS[outlets.length] ?? outlets.length} outlet${outlets.length === 1 ? '' : 's'} in Sahiwal: ${list}`;
}

function deliveryCharge(settings: FaqSettings | null | undefined): Pick<FaqEntry, 'answer' | 'more'> {
  if (!settings) return { answer: 'The cart and checkout show the delivery charge for your address before you place your order.' };
  const free = positive(settings.freeDeliveryThreshold) ? ` Orders of ${formatCurrency(settings.freeDeliveryThreshold)} or more are delivered free.` : '';
  const urgent = urgentSet(settings) ? ` Urgent delivery in Sahiwal is ${formatCurrency(settings.urgentCharge)}.` : '';
  if (zonesSet(settings)) {
    return {
      answer: `${formatCurrency(settings.withinCityCharge)} within Sahiwal and ${formatCurrency(settings.outsideCityCharge)} anywhere else in Pakistan.`,
      more: `The checkout works it out from your location.${free}${urgent}`,
    };
  }
  if (settings.deliveryPricing === 'distance' && positive(settings.deliveryRatePerKm)) {
    const minimum = positive(settings.deliveryMinCharge) ? `, at least ${formatCurrency(settings.deliveryMinCharge)}` : '';
    return {
      answer: `It depends on the road distance from our shop: ${formatCurrency(settings.deliveryRatePerKm)} per km${minimum}.`,
      more: `The checkout works it out from your map pin before you order.${free}${urgent}`,
    };
  }
  if (settings.deliveryPricing === 'flat' && settings.deliveryCharge >= 0) {
    return {
      answer:
        settings.deliveryCharge === 0 ? 'Delivery is free.' : `A fixed ${formatCurrency(settings.deliveryCharge)} per order, anywhere we deliver in Sahiwal.`,
      ...((free || urgent) && { more: `${free}${urgent}`.trim() }),
    };
  }
  return { answer: 'The cart and checkout show the delivery charge for your address before you place your order.' };
}

function deliveryArea(settings: FaqSettings | null | undefined): Pick<FaqEntry, 'answer' | 'more'> {
  if (zonesSet(settings)) {
    return {
      answer: 'Anywhere in Pakistan: homes, schools and offices in Sahiwal and every other city.',
      more: 'At checkout, search your area or pin your location and the site shows your delivery charge.',
    };
  }
  if (settings?.deliveryPricing === 'distance' && positive(settings.deliveryMaxKm)) {
    return {
      answer: `Anywhere within ${settings.deliveryMaxKm} km by road of our shop in Sahiwal.`,
      more: 'At checkout, pin your location on the map and the site tells you whether we can deliver there.',
    };
  }
  return {
    answer: 'Homes, schools and offices in Sahiwal.',
    more: 'Enter your address at checkout; the cart shows the delivery charge before you order.',
  };
}

function minimumOrder(settings: FaqSettings | null | undefined): Pick<FaqEntry, 'answer' | 'more'> {
  if (!settings) return { answer: 'The cart and checkout tell you if your order is below the minimum amount.' };
  if (!positive(settings.minimumOrderAmount)) return { answer: 'No. You can order any amount online.' };
  return {
    answer: `Yes: online orders need at least ${formatCurrency(settings.minimumOrderAmount)} of products, before delivery.`,
    more: 'The cart shows how much more to add.',
  };
}

function categoryList(categories: string[] | null | undefined): string | undefined {
  const names = (categories ?? []).map((name) => name.trim()).filter(Boolean);
  return names.length > 0 ? `Our categories: ${names.join(', ')}.` : undefined;
}

/** The FAQ: 15 questions, answers first. */
export function faqEntries({ settings, leadMinutes, categories }: FaqFacts = {}): FaqEntry[] {
  const hours = settings?.storeHours ?? DEFAULT_STORE_HOURS;
  const note = hoursNote(hours);
  const cutoff = positive(leadMinutes) ? `Each delivery time stops taking orders ${leadMinutes} minutes before it starts. ` : '';
  const categoriesLine = categoryList(categories);

  return [
    {
      id: 'buy-online',
      question: 'Where can I buy stationery online in Sahiwal?',
      answer: `Right here at ${siteName()}, the online shop of ${BRAND.name} in Sahiwal.`,
      more: 'Add products to your cart and check out, or order on WhatsApp, by phone or in the shop.',
      link: { href: ORDER_TUTORIAL_PATH, label: 'Watch how to order' },
    },
    {
      id: 'location',
      question: `Where is ${BRAND.name} in Sahiwal?`,
      answer: `${outletsSentence()}.`,
      more: `Call or WhatsApp ${STORE_CONTACT.phoneDisplay} if you need directions.`,
      link: { href: STORE_CONTACT.directionsUrl, label: 'Get directions on Google Maps', external: true },
    },
    {
      id: 'timings',
      question: 'What are your shop timings? Are you open on Friday?',
      answer: `${hoursRows(hours)
        .map((row) => `${row.label}, ${row.value}`)
        .join('. ')}.`,
      ...(note && { more: note }),
    },
    {
      id: 'delivery-speed',
      question: 'How fast do you deliver stationery to homes in Sahiwal?',
      ...deliverySpeed(settings),
    },
    {
      id: 'delivery-area',
      question: 'Where do you deliver? Do you deliver outside Sahiwal?',
      ...deliveryArea(settings),
    },
    {
      id: 'delivery-charge',
      question: 'How much is the delivery charge in Sahiwal?',
      ...deliveryCharge(settings),
    },
    {
      id: 'minimum-order',
      question: 'Is there a minimum order amount?',
      ...minimumOrder(settings),
    },
    {
      id: 'payment',
      question: 'Can I pay cash on delivery?',
      ...payment(settings),
    },
    {
      id: 'whatsapp',
      question: 'Can I order stationery on WhatsApp?',
      answer: `Yes. Send your list, or a photo of your school’s list, to ${STORE_CONTACT.phoneDisplay} on WhatsApp and we reply with the total.`,
      more: 'We deliver it to your door and you pay cash on delivery.',
      link: { href: STORE_CONTACT.whatsappUrl, label: 'Chat on WhatsApp', external: true },
    },
    {
      id: 'account',
      question: 'Do I need an account to order online?',
      answer: 'No. Check out as a guest with your name, phone number and address.',
      more: 'With a free account, your orders are listed under Your Orders.',
    },
    {
      id: 'delivery-time',
      question: 'Can I choose a delivery time?',
      ...(urgentSet(settings)
        ? {
            answer: 'Yes, with urgent delivery in Sahiwal: at checkout you choose one of the delivery times we offer, today or on the next open day.',
            more: `${cutoff}On the shop’s days off, the website shows a notice and takes no orders.`,
          }
        : {
            answer: settings
              ? 'Not online: normal delivery arrives within 7 days.'
              : 'The checkout shows the delivery options we offer, with their delivery times.',
            more: 'On the shop’s days off, the website shows a notice and takes no orders.',
          }),
    },
    {
      id: 'products',
      question: 'What stationery and school supplies do you sell?',
      answer: 'School, office and art supplies and everyday essentials: pens, pencils, notebooks, paper, files and more.',
      ...(categoriesLine && { more: categoriesLine }),
      link: { href: '/products', label: 'Browse all products' },
    },
    {
      id: 'prices',
      question: 'Can I see prices and stock before I order?',
      answer: 'Yes. Every product page shows the current price in rupees (PKR) and whether it is in stock.',
      more: 'Your cart and checkout check prices and stock again, so the total is always up to date.',
    },
    {
      id: 'returns',
      question: 'Can I return or exchange an item?',
      answer: `Yes, within ${RETURN_WINDOW_DAYS} days: the item must be unused, in its original packaging, with your order number or receipt.`,
      more: 'Opened or used consumables, such as ink, glue and refills, can’t be returned. Choose an exchange or a refund.',
      link: { href: RETURN_POLICY_PATH, label: 'Read the return policy' },
    },
    {
      id: 'out-of-stock',
      question: 'What if a product is out of stock?',
      answer: 'Message or call us to check when it will be back, or to pre-order it.',
      more: 'We’ll let you know as soon as it is back in stock.',
    },
  ];
}

/** An entry's whole text (the answer, then its detail): what the page shows and the JSON-LD says. */
export const faqText = (entry: FaqEntry) => (entry.more ? `${entry.answer} ${entry.more}` : entry.answer);

/** The questions the contact page shows, with a link to the rest. */
export const CONTACT_FAQ_IDS = ['buy-online', 'payment', 'delivery-speed', 'out-of-stock'];
