import { llmsTxt } from '../llms-txt';
import { STORE_CONTACT } from '../store-contact';

const saved = { ...process.env };
beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://www.example.com';
});
afterEach(() => {
  process.env = { ...saved };
});

const settings = {
  deliveryPricing: 'distance' as const,
  deliveryCharge: 89,
  freeDeliveryThreshold: 0,
  deliveryRatePerKm: 25,
  deliveryMinCharge: 70,
  deliveryMaxKm: 12,
  minimumOrderAmount: 500,
};

const categories = [
  { name: 'Art Supplies', description: 'Colours, brushes and sketchbooks.\nFor school and hobby.' },
  { name: 'Stationery', description: null },
];

describe('/llms.txt', () => {
  // Built in each test, after the site URL is set.
  let text = '';
  let lines: string[] = [];
  beforeEach(() => {
    text = llmsTxt({ settings, categories });
    lines = text.split('\n');
  });

  test('the llmstxt.org shape: a title, a summary quote, then sections of links', () => {
    expect(lines[0]).toBe('# Bharawan Di Hatti');
    expect(lines[2]).toMatch(/^> Stationery, school, office and art supplies .* Sahiwal, Punjab, Pakistan\. Order online at example\.com/);
    for (const heading of ['## Key facts', '## Shop', '## Help', '## Optional']) expect(lines).toContain(heading);
  });

  test('the facts people ask about: address, phone, timings, delivery, minimum order, payment, returns', () => {
    expect(text).toContain('- Outlets: Outlet 1, Urdu Bazaar; Outlet 2, Pak Pattan Bazaar; Outlet 3, Sadar Bazaar (all in Sahiwal, Punjab, Pakistan)');
    expect(text).toContain(`- Phone and WhatsApp: ${STORE_CONTACT.phoneDisplay}`);
    expect(text).toContain('Saturday to Thursday 8:00 AM – 9:00 PM');
    expect(text).toContain('₨25 per km, at least ₨70');
    expect(text).toContain('within 12 km by road');
    expect(text).toContain('- Minimum order: Yes: online orders need at least ₨500 of products, before delivery.');
    expect(text).toContain('cash on delivery');
    expect(text).toContain('within 14 days');
  });

  test('absolute links to the categories (first sentence of their description) and the key pages', () => {
    expect(text).toContain('- [Art Supplies](https://www.example.com/categories/art-supplies): Colours, brushes and sketchbooks.');
    expect(text).toContain('- [Stationery](https://www.example.com/categories/stationery)\n');
    for (const path of ['/products', '/faq', '/how-to-order', '/contact', '/return-policy', '/privacy-policy', '/sitemap.xml']) {
      expect(text).toContain(`](https://www.example.com${path})`);
    }
    expect(text).not.toMatch(/\]\(\//);
  });

  test('without the categories or settings: still the shop and its pages, no made-up delivery numbers', () => {
    const bare = llmsTxt();
    expect(bare).toContain('# Bharawan Di Hatti');
    expect(bare).toContain('](https://www.example.com/faq)');
    expect(bare).not.toMatch(/per km/);
  });
});

describe('/llms.txt delivery and brands', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://www.example.com';
  });

  test('city zones: home delivery across Pakistan, normal within 7 days, urgent in Sahiwal', () => {
    const zones = { ...settings, deliveryPricing: 'zones' as const, withinCityCharge: 150, outsideCityCharge: 400, urgentEnabled: true, urgentCharge: 300 };
    const text = llmsTxt({ settings: zones, categories });
    expect(text).toContain('home delivery across Pakistan, cash on delivery.');
    expect(text).toContain('- Delivery: Normal delivery arrives within 7 days, anywhere in Pakistan.');
    expect(text).toContain('₨150 within Sahiwal and ₨400 anywhere else in Pakistan.');
    expect(text).not.toMatch(/same day|same-day/i);
  });

  test('the brands with products on sale are linked', () => {
    const text = llmsTxt({ settings, categories, brands: [{ name: 'Dollar', slug: 'dollar', productCount: 2 }, { name: 'Piano', slug: 'piano', productCount: 0 }] });
    expect(text).toContain('- [Brands](https://www.example.com/brands): every brand, with its products by category');
    expect(text).toContain('- [Dollar](https://www.example.com/brands/dollar)');
    expect(text).not.toContain('/brands/piano');
  });
});
