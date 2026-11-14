import { CONTACT_FAQ_IDS, faqEntries, faqText, type FaqSettings } from '../faq';

const saved = { ...process.env };
beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://www.example.com';
});
afterEach(() => {
  process.env = { ...saved };
});

// The production settings when this was written: by road distance, no free delivery, ₨500 minimum.
const distance: FaqSettings = {
  deliveryPricing: 'distance',
  deliveryCharge: 89,
  freeDeliveryThreshold: 0,
  deliveryRatePerKm: 25,
  deliveryMinCharge: 70,
  deliveryMaxKm: 12,
  minimumOrderAmount: 500,
};
const flat: FaqSettings = { ...distance, deliveryPricing: 'flat', deliveryCharge: 150, freeDeliveryThreshold: 3000, minimumOrderAmount: 0 };

const answer = (id: string, facts: Parameters<typeof faqEntries>[0] = {}) => faqEntries(facts).find((entry) => entry.id === id)!;

/** Sentences: a stop followed by a capital letter or the end ("Street No. 1" and "8:00 AM" are not ends). */
const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[A-Z])/).length;

describe('the FAQ', () => {
  test('15 different questions, each answered directly in one or two sentences', () => {
    const entries = faqEntries({ settings: distance, leadMinutes: 60, categories: ['Stationery', 'Art Supplies'] });
    expect(entries).toHaveLength(15);
    expect(new Set(entries.map((entry) => entry.question)).size).toBe(15);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(15);
    for (const entry of entries) {
      expect(entry.question.endsWith('?')).toBe(true);
      expect(sentences(entry.answer)).toBeLessThanOrEqual(2);
      expect(entry.answer.length).toBeLessThanOrEqual(200);
    }
  });

  test('the shop, its address and timings come from the store details', () => {
    expect(answer('buy-online').answer).toBe(
      'Right here at example.com, the online shop of Bharawan Di Hatti in Sahiwal.',
    );
    expect(answer('location').answer).toBe('Three outlets in Sahiwal: Outlet 1 in Urdu Bazaar, Outlet 2 in Pak Pattan Bazaar and Outlet 3 in Sadar Bazaar.');
    expect(answer('timings').answer).toBe('Saturday to Thursday, 8:00 AM – 9:00 PM. Friday, 8:00 – 11:00 AM and 3:00 – 9:00 PM.');
    expect(answer('timings').more).toBe('Closed on Friday from 11:00 AM to 3:00 PM.');
  });

  test('the timings are the hours the admin set', () => {
    const storeHours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, ranges: day === 0 ? [] : [{ open: '10:00', close: '20:00' }] }));
    const timings = faqEntries({ settings: { ...flat, storeHours } }).find((entry) => entry.id === 'timings')!;
    expect(timings.answer).toBe('Monday to Saturday, 10:00 AM – 8:00 PM. Sunday, Closed.');
    expect(timings).not.toHaveProperty('more');
  });

  test('delivery priced by road distance: the rate, the minimum charge and the farthest distance', () => {
    expect(answer('delivery-charge', { settings: distance }).answer).toBe('It depends on the road distance from our shop: ₨25 per km, at least ₨70.');
    expect(answer('delivery-charge', { settings: distance }).more).toBe('The checkout works it out from your map pin before you order.');
    expect(answer('delivery-area', { settings: distance }).answer).toBe('Anywhere within 12 km by road of our shop in Sahiwal.');
    expect(answer('minimum-order', { settings: distance }).answer).toBe('Yes: online orders need at least ₨500 of products, before delivery.');
  });

  test('a fixed charge, free above the threshold, and no minimum order', () => {
    expect(answer('delivery-charge', { settings: flat })).toMatchObject({
      answer: 'A fixed ₨150 per order, anywhere we deliver in Sahiwal.',
      more: 'Orders of ₨3,000 or more are delivered free.',
    });
    expect(answer('delivery-area', { settings: flat }).answer).toBe('Homes, schools and offices in Sahiwal.');
    expect(answer('minimum-order', { settings: flat }).answer).toBe('No. You can order any amount online.');
  });

  test('settings that could not be loaded: no made-up numbers', () => {
    for (const id of ['delivery-charge', 'delivery-area', 'minimum-order']) expect(faqText(answer(id))).not.toMatch(/₨|\d+ km/);
  });

  test('the order cutoff and the live categories when they are known', () => {
    expect(answer('delivery-time', { leadMinutes: 60 }).more).toBe(
      'Each delivery time stops taking orders 60 minutes before it starts. On the shop’s days off, the website shows a notice and takes no orders.',
    );
    expect(answer('delivery-time').more).toBe('On the shop’s days off, the website shows a notice and takes no orders.');
    expect(answer('products', { categories: ['Stationery', ' Art Supplies '] }).more).toBe('Our categories: Stationery, Art Supplies.');
    expect(answer('products').more).toBeUndefined();
  });

  test('the return answer is the return policy’s, and the contact page picks existing entries', () => {
    expect(answer('returns').answer).toContain('within 14 days');
    expect(answer('returns').link).toEqual({ href: '/return-policy', label: 'Read the return policy' });
    const ids = faqEntries().map((entry) => entry.id);
    for (const id of CONTACT_FAQ_IDS) expect(ids).toContain(id);
  });

  test('an entry’s text is its answer, then its detail', () => {
    expect(faqText({ id: 'x', question: 'Q?', answer: 'Yes.', more: 'Detail.' })).toBe('Yes. Detail.');
    expect(faqText({ id: 'x', question: 'Q?', answer: 'Yes.' })).toBe('Yes.');
  });
});
