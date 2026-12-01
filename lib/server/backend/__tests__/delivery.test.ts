import type { RateCard } from '@/lib/courier-rate-card';
import type { DeliveryCity } from '@/lib/delivery-cities';
import {
  changedChargeMessage,
  DELIVERY_MESSAGES,
  deliveryColumns,
  parseDeliverySettingsUpdate,
  parseThreshold,
  publicSettings,
  quoteDelivery,
  quoteMessage,
  type DeliverySettings,
} from '../delivery';

// This test's own stub of the shop's city list (in the app it comes from Leopards only).
const CITIES: DeliveryCity[] = [
  { name: 'Sahiwal', id: '1' },
  { name: 'Lahore', id: '2' },
  { name: 'Okara', id: '7' },
];

// What delivery costs for a cart or an order (lib/server/backend/delivery.ts): a pickup nothing, a
// delivery the courier's cheapest service by weight and city (lib/server/__tests__/courier-tariff.test.ts
// has the formula's cases), free from the free-delivery amount; and PUT /settings' two fields.

const CARD: RateCard = {
  express: {
    zoned: true,
    slabs: [
      { upToGrams: 250, local: 100, other: 150 },
      { upToGrams: 500, local: 100, other: 160 },
      { upToGrams: 1000, local: 120, other: 180 },
    ],
    extraStepGrams: 1000,
    extraLocal: 60,
    extraOther: 100,
    fuelPercent: 15,
    gstPercent: 16,
  },
  economy: {
    zoned: false,
    slabs: [{ upToGrams: 5000, local: 400, other: 400 }],
    extraStepGrams: 1000,
    extraLocal: 80,
    extraOther: 80,
    fuelPercent: 15,
    gstPercent: 16,
  },
  overland: {
    zoned: false,
    slabs: [{ upToGrams: 10000, local: 500, other: 500 }],
    extraStepGrams: 1000,
    extraLocal: 50,
    extraOther: 50,
    fuelPercent: 15,
    gstPercent: 16,
  },
};

const settings: DeliverySettings = { rateCard: CARD, originCity: 'Sahiwal', defaultWeightGrams: 500, freeDeliveryThreshold: 4000, minimumOrderAmount: 0 };
const kilo = [{ weightGrams: 1000, quantity: 1, packSize: null }];

describe('quoteDelivery', () => {
  test('a delivery within the origin city and to another city', () => {
    expect(quoteDelivery({ cities: CITIES, type: 'delivery', city: 'Sahiwal', subtotal: 500, lines: kilo, settings })).toMatchObject({
      status: 'priced',
      city: 'Sahiwal',
      charge: 160.08,
      courier: { zone: 'local', chosen: { code: 'express' } },
    });
    expect(quoteDelivery({ cities: CITIES, type: 'delivery', city: 'lahore', subtotal: 500, lines: kilo, settings })).toMatchObject({
      city: 'Lahore',
      charge: 240.12,
    });
  });

  test("the snapshot keeps the rate card and every service's price", () => {
    const quote = quoteDelivery({ cities: CITIES, type: 'delivery', city: 'Okara', subtotal: 500, lines: kilo, settings });
    expect(quote.snapshot).toMatchObject({
      version: 1,
      city: 'Okara',
      originCity: 'Sahiwal',
      zone: 'other',
      weightGrams: 1000,
      chosen: 'express',
      rateCard: CARD,
    });
    expect(quote.snapshot?.services).toHaveLength(3);
  });

  test('no charge without a listed city; nothing for a pickup', () => {
    expect(quoteMessage(quoteDelivery({ cities: CITIES, type: 'delivery', city: undefined, subtotal: 500, lines: kilo, settings }))).toBe(
      DELIVERY_MESSAGES.needsCity,
    );
    expect(quoteMessage(quoteDelivery({ cities: CITIES, type: 'delivery', city: 'Nowhere', subtotal: 500, lines: kilo, settings }))).toBe(
      DELIVERY_MESSAGES.unknownCity,
    );
    expect(quoteMessage(quoteDelivery({ cities: [], type: 'delivery', city: 'Sahiwal', subtotal: 500, lines: kilo, settings }))).toBe(
      'Delivery is not available right now, please choose Pickup.',
    );
    const pickup = quoteDelivery({ cities: CITIES, type: 'pickup', city: 'Lahore', subtotal: 500, lines: kilo, settings });
    expect(pickup).toMatchObject({ status: 'pickup', charge: 0, city: null, weightGrams: 1000 });
    expect(quoteMessage(pickup)).toBeNull();
  });

  test('free from the free-delivery amount; 0 turns that off', () => {
    expect(quoteDelivery({ cities: CITIES, type: 'delivery', city: 'Sahiwal', subtotal: 3999.99, lines: kilo, settings }).charge).toBe(160.08);
    expect(quoteDelivery({ cities: CITIES, type: 'delivery', city: 'Sahiwal', subtotal: 4000, lines: kilo, settings })).toMatchObject({
      charge: 0,
      free: true,
    });
    expect(
      quoteDelivery({ cities: CITIES, type: 'delivery', city: 'Sahiwal', subtotal: 9000, lines: kilo, settings: { ...settings, freeDeliveryThreshold: 0 } })
        .charge,
    ).toBe(160.08);
  });
});

describe('deliveryColumns', () => {
  test('what create_order stores for a delivery', () => {
    const quote = quoteDelivery({ cities: CITIES, type: 'delivery', city: 'Sahiwal', subtotal: 500, lines: kilo, settings });
    expect(deliveryColumns(quote)).toMatchObject({
      delivery_type: 'delivery',
      delivery_service: 'express',
      delivery_weight_grams: '1000',
      delivery_charge_calculated: '160.08',
      delivery_charge_source: 'calculated',
      delivery_quote: quote.snapshot,
    });
  });

  test('a pickup, and a charge staff set themselves', () => {
    const pickup = quoteDelivery({ cities: CITIES, type: 'pickup', city: null, subtotal: 500, lines: kilo, settings });
    expect(deliveryColumns(pickup)).toEqual({
      delivery_type: 'pickup',
      delivery_weight_grams: '1000',
      delivery_charge_calculated: '0.00',
      delivery_charge_source: 'calculated',
    });
    expect(deliveryColumns(pickup, { source: 'manual', setBy: 7 })).toMatchObject({ delivery_charge_source: 'manual', delivery_charge_set_by: '7' });
  });
});

test('a changed charge names the city', () => {
  expect(changedChargeMessage(320.16, 'Lahore')).toBe('The delivery charge to Lahore is now ₨320.16. Please check your order and place it again.');
  expect(changedChargeMessage(0, null)).toBe('The delivery charge is now ₨0. Please check your order and place it again.');
});

describe('PUT /settings', () => {
  const current = { freeDeliveryThreshold: 4000, minimumOrderAmount: 0 };

  test('the free-delivery amount and the minimum order, each on its own', () => {
    expect(parseDeliverySettingsUpdate({ freeDeliveryThreshold: '2500.5' }, current)).toEqual({
      next: { freeDeliveryThreshold: 2500.5, minimumOrderAmount: 0 },
      errors: [],
    });
    expect(parseDeliverySettingsUpdate({ minimumOrderAmount: 500 }, current)).toEqual({
      next: { freeDeliveryThreshold: 4000, minimumOrderAmount: 500 },
      errors: [],
    });
  });

  test('without either it is the free-delivery message, as before', () => {
    expect(parseDeliverySettingsUpdate({}, current).errors).toEqual([DELIVERY_MESSAGES.threshold]);
    expect(parseDeliverySettingsUpdate({ deliveryPricing: 'flat' }, current).errors).toEqual([DELIVERY_MESSAGES.threshold]);
  });

  test('refused values', () => {
    expect(parseDeliverySettingsUpdate({ freeDeliveryThreshold: -1 }, current).errors).toEqual([DELIVERY_MESSAGES.threshold]);
    expect(parseDeliverySettingsUpdate({ minimumOrderAmount: 10.5 }, current).errors).toEqual([DELIVERY_MESSAGES.minimumOrder]);
    expect(parseThreshold('abc')).toBeNaN();
    expect(parseThreshold('1,000')).toBe(1000);
  });

  test('customers see the free-delivery amount and the minimum order, never the rates', () => {
    expect(publicSettings(settings)).toEqual({ freeDeliveryThreshold: 4000, minimumOrderAmount: 0 });
  });
});
