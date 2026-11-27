import { faqEntries, faqText, type FaqSettings } from '../faq';
import { shippingPolicySections, statement } from '../shipping-policy';
import { outletAddress, STORE_OUTLETS } from '../store-contact';

const saved = { ...process.env };
beforeEach(() => {
  process.env.NEXT_PUBLIC_SITE_URL = 'https://www.example.com';
});
afterEach(() => {
  process.env = { ...saved };
});

const distance: FaqSettings = { freeDeliveryThreshold: 0, minimumOrderAmount: 500 };
const flat: FaqSettings = { freeDeliveryThreshold: 3000, minimumOrderAmount: 0 };

const section = (id: string, facts: Parameters<typeof shippingPolicySections>[0] = {}) => shippingPolicySections(facts).find((entry) => entry.id === id)!;
const text = (id: string, facts: Parameters<typeof shippingPolicySections>[0] = {}) => section(id, facts).text.join(' ');
// The FAQ's answer, without its "Yes." or "No.": the policy states it.
const faq = (id: string, settings: FaqSettings | null) => statement(faqText(faqEntries({ settings }).find((entry) => entry.id === id)!));

describe('the shipping policy', () => {
  test('says what the FAQ says about the area, speed, charges and minimum order', () => {
    for (const settings of [distance, flat, null]) {
      expect(text('area', { settings })).toBe(faq('delivery-area', settings));
      expect(text('speed', { settings })).toBe(faq('delivery-speed', settings));
      expect(text('charges', { settings })).toContain(faq('delivery-charge', settings));
      expect(text('minimum', { settings })).toBe(faq('minimum-order', settings));
      expect(text('payment', { settings })).toContain(faq('payment', settings));
    }
  });

  test('states the FAQ’s answers without their Yes or No', () => {
    expect(statement('No. You can order any amount online.')).toBe('You can order any amount online.');
    expect(statement('Yes: online orders need at least ₨500 of products, before delivery.')).toBe(
      'Online orders need at least ₨500 of products, before delivery.',
    );
    expect(statement('Normal delivery arrives within 7 days.')).toBe('Normal delivery arrives within 7 days.');
    expect(text('minimum', { settings: flat })).toBe('You can order any amount online.');
    expect(text('payment', { settings: flat }).startsWith('Online orders are cash on delivery')).toBe(true);
  });

  test('every section has a title and text, and the ids differ', () => {
    const sections = shippingPolicySections({ settings: distance });
    expect(new Set(sections.map((entry) => entry.id)).size).toBe(sections.length);
    for (const entry of sections) {
      expect(entry.title).not.toBe('');
      expect(entry.text.length).toBeGreaterThan(0);
    }
  });

  test('courier delivery by city and weight, pickup free; no charge to confirm, no delivery times', () => {
    expect(text('area', { settings: flat })).toContain('Anywhere in Pakistan, by courier');
    expect(text('charges', { settings: flat })).toContain('your city and your order’s weight');
    expect(text('charges', { settings: flat })).toContain('Pickup from our shop is free.');
    expect(text('charges', { settings: distance })).not.toContain('To be confirmed');
    expect(text('speed', { settings: flat })).not.toMatch(/urgent|minutes/i);
  });

  test('online payment lines only while PayFast is set up', () => {
    expect(text('payment', { settings: { ...flat, onlinePayments: true } })).toContain('isn’t paid by its deadline is cancelled');
    expect(text('payment', { settings: flat })).not.toContain('deadline');
  });

  test('damaged or wrong items: WhatsApp, the return window and refunds, with the policy linked', () => {
    expect(text('problems')).toContain('0324 7888 628');
    expect(text('problems')).toContain('within 14 days');
    expect(text('problems')).toContain('within 7 working days');
    expect(section('problems').link).toEqual({ href: '/return-policy', label: 'Read the return and refund policy' });
  });
});

describe('the outlets’ addresses', () => {
  test('the shop’s name, the bazaar, then the city', () => {
    expect(STORE_OUTLETS.map(outletAddress)).toEqual([
      'Bharawan Di Hatti, Urdu Bazar, Sahiwal, Punjab, Pakistan',
      'Bharawan Di Hatti, Pakpattan Bazar, Sahiwal, Punjab, Pakistan',
      'Bharawan Di Hatti, Sadar Bazar, Sahiwal, Punjab, Pakistan',
    ]);
  });
});
