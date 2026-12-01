import { CONTACT_FAQ_IDS, faqEntries, faqText, type FaqSettings } from '../faq';

const saved = { ...process.env };
beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://www.example.com';
});
afterEach(() => {
  process.env = { ...saved };
});

// Delivery by courier, priced by city and weight: no free delivery and a ₨500 minimum, or free from ₨3,000
// and no minimum.
const distance: FaqSettings = { freeDeliveryThreshold: 0, minimumOrderAmount: 500 };
const flat: FaqSettings = { freeDeliveryThreshold: 3000, minimumOrderAmount: 0 };

const answer = (id: string, facts: Parameters<typeof faqEntries>[0] = {}) => faqEntries(facts).find((entry) => entry.id === id)!;

/** Sentences: a stop followed by a capital letter or the end ("Street No. 1" and "8:00 AM" are not ends). */
const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[A-Z])/).length;

describe('the FAQ', () => {
  test('15 different questions, each answered directly in one or two sentences', () => {
    const entries = faqEntries({ settings: distance, categories: ['Stationery', 'Art Supplies'] });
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
    expect(answer('buy-online').answer).toBe('Right here at example.com, the online shop of Bharawan Di Hatti in Sahiwal.');
    expect(answer('location').answer).toBe('Three outlets in Sahiwal: Outlet 1 in Urdu Bazar, Outlet 2 in Pakpattan Bazar and Outlet 3 in Sadar Bazar.');
    expect(answer('timings').answer).toBe('Saturday to Thursday, 8:00 AM – 9:00 PM. Friday, 8:00 – 11:00 AM and 3:00 – 9:00 PM.');
    expect(answer('timings').more).toBe('Closed on Friday from 11:00 AM to 3:00 PM.');
  });

  test('the timings are the hours the admin set', () => {
    const storeHours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, ranges: day === 0 ? [] : [{ open: '10:00', close: '20:00' }] }));
    const timings = faqEntries({ settings: { ...flat, storeHours } }).find((entry) => entry.id === 'timings')!;
    expect(timings.answer).toBe('Monday to Saturday, 10:00 AM – 8:00 PM. Sunday, Closed.');
    expect(timings).not.toHaveProperty('more');
  });

  test('delivery by courier anywhere in Pakistan, its charge by city and weight, pickup free', () => {
    expect(answer('delivery-charge', { settings: distance })).toMatchObject({
      answer: 'It depends on your city and your order’s weight: the checkout shows the delivery charge before you place your order.',
      more: 'Pickup from our shop is free.',
    });
    expect(answer('delivery-area', { settings: distance }).answer).toBe('Anywhere in Pakistan, by courier, cash on delivery.');
    expect(answer('delivery-area', { settings: distance }).more).toContain('pick up from Outlet 1, Urdu Bazar');
    expect(answer('minimum-order', { settings: distance }).answer).toBe('Yes: online orders need at least ₨500 of products, before delivery.');
  });

  test('free above the threshold, and no minimum order', () => {
    expect(answer('delivery-charge', { settings: flat }).more).toBe('Orders of ₨3,000 or more are delivered free. Pickup from our shop is free.');
    expect(answer('minimum-order', { settings: flat }).answer).toBe('No. You can order any amount online.');
  });

  test('within 7 days, whichever courier service carries it; no service or time named', () => {
    expect(answer('delivery-speed', { settings: flat })).toMatchObject({
      answer: 'Delivery arrives within 7 days.',
      more: 'Or pick up your order from Outlet 1 in Urdu Bazar, Sahiwal, free: we call you when it is ready.',
    });
    for (const entry of faqEntries({ settings: flat })) {
      expect(faqText(entry)).not.toMatch(/same day|same-day|urgent|Express|Overland|Economy|24 hours/i);
    }
  });

  test('settings that could not be loaded: no made-up numbers', () => {
    for (const id of ['delivery-charge', 'delivery-area', 'minimum-order']) expect(faqText(answer(id))).not.toMatch(/₨|\d+ km/);
  });

  test('no delivery time online, and the live categories when they are known', () => {
    expect(answer('delivery-time', { settings: flat }).answer).toBe(
      'Not online: delivery arrives within 7 days. For a pickup, we call you when your order is ready to collect.',
    );
    expect(answer('delivery-time', { settings: flat }).more).toBe('On the shop’s days off, the website shows a notice and takes no orders.');
    expect(answer('products', { categories: ['Stationery', ' Art Supplies '] }).more).toBe('Our categories: Stationery, Art Supplies.');
    expect(answer('products').more).toBeUndefined();
  });

  test('the return answer is the return policy’s, and the contact page picks existing entries', () => {
    expect(answer('returns').answer).toContain('within 14 days');
    expect(answer('returns').more).toContain('we refund the way you paid, within 7 working days.');
    expect(answer('returns').link).toEqual({ href: '/return-policy', label: 'Read the return and refund policy' });
    const ids = faqEntries().map((entry) => entry.id);
    for (const id of CONTACT_FAQ_IDS) expect(ids).toContain(id);
  });

  test('an entry’s text is its answer, then its detail', () => {
    expect(faqText({ id: 'x', question: 'Q?', answer: 'Yes.', more: 'Detail.' })).toBe('Yes. Detail.');
    expect(faqText({ id: 'x', question: 'Q?', answer: 'Yes.' })).toBe('Yes.');
  });
  test('payment: cash on delivery, and online only while PayFast is set up', () => {
    const answer = (settings: FaqSettings) => faqEntries({ settings }).find((entry) => entry.id === 'payment')!;
    expect(answer(distance).answer).toBe('Yes. Online orders are cash on delivery: you pay when your order arrives.');
    expect(answer({ ...distance, onlinePayments: true }).answer).toBe(
      'Yes. Pay cash on delivery, or pay online at checkout with a bank card or bank account, Easypaisa or JazzCash.',
    );
    expect(answer({ ...distance, onlinePayments: true }).more).toContain('never entered on our site');
  });
});
