import { bill } from '@/lib/bill';
import type { RateCard } from '@/lib/courier-rate-card';
import type { DeliveryCity } from '@/lib/delivery-cities';
import { courierZone, quoteCourier, serviceCharge } from '../courier-tariff';
import { cartWeight, quoteDelivery, type DeliverySettings } from '../backend/delivery';

// This test's own stub of the shop's city list (in the app it comes from Leopards only).
const CITIES: DeliveryCity[] = [
  { name: 'Sahiwal', id: '1' },
  { name: 'Lahore', id: '2' },
  { name: 'Okara', id: '7' },
];

// The courier's charge (lib/server/courier-tariff.ts), on the contract's rate card (Appendix B), the
// values 20261125000002 seeds: Express zoned 250 g 100/150, 500 g 100/160, 1 kg 120/180, each further kg
// 60/100; Economy 400 up to 5 kg, then 80 a kg; Overland 500 up to 10 kg, then 50 a kg; fuel 15%, GST 16%.
const CONTRACT: RateCard = {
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

const base = (code: keyof RateCard, grams: number, zone: 'local' | 'other' = 'local') => serviceCharge(CONTRACT[code], grams, zone).base;

describe('Express slabs: the boundaries', () => {
  test.each([
    [1, 100, 150],
    [250, 100, 150],
    [251, 100, 160],
    [500, 100, 160],
    [501, 120, 180],
    [1000, 120, 180],
    [1001, 180, 280],
    [2000, 180, 280],
    [2001, 240, 380],
  ])('%i g: local %i, other cities %i', (grams, local, other) => {
    expect(base('express', grams, 'local')).toBe(local);
    expect(base('express', grams, 'other')).toBe(other);
  });
});

describe('Economy and Overland: the minimum up to their limit, then each started kg', () => {
  test('Economy: 400 up to 5 kg, 480 from 5.001 kg', () => {
    expect(base('economy', 1)).toBe(400);
    expect(base('economy', 5000)).toBe(400);
    expect(base('economy', 5001)).toBe(480);
    expect(base('economy', 6000)).toBe(480);
    expect(base('economy', 6001)).toBe(560);
  });

  test('Overland: 500 up to 10 kg, 550 at 10.5 kg', () => {
    expect(base('overland', 10000)).toBe(500);
    expect(base('overland', 10500)).toBe(550);
    expect(base('overland', 11000)).toBe(550);
    expect(base('overland', 11001)).toBe(600);
  });

  test('all over Pakistan: the same price within the origin city and elsewhere', () => {
    expect(base('economy', 7000, 'other')).toBe(base('economy', 7000, 'local'));
    expect(base('overland', 12000, 'other')).toBe(base('overland', 12000, 'local'));
  });
});

describe('fuel and GST', () => {
  test('fuel on the base, GST on base and fuel, to the paisa', () => {
    // 240 base: fuel 36, GST 16% of 276 = 44.16, total 320.16.
    expect(serviceCharge(CONTRACT.express, 3000, 'local')).toEqual({ base: 240, fuel: 36, gst: 44.16, total: 320.16 });
    // 400 base: fuel 60, GST 73.60, total 533.60.
    expect(serviceCharge(CONTRACT.economy, 3000, 'local')).toEqual({ base: 400, fuel: 60, gst: 73.6, total: 533.6 });
    expect(serviceCharge(CONTRACT.overland, 3000, 'local')).toEqual({ base: 500, fuel: 75, gst: 92, total: 667 });
  });

  test('half a paisa rounds up, exactly', () => {
    const odd = { ...CONTRACT.express, slabs: [{ upToGrams: 1000, local: 0.05, other: 0.05 }], fuelPercent: 10, gstPercent: 0 };
    // 10% of ₨0.05 is half a paisa: one paisa.
    expect(serviceCharge(odd, 500, 'local')).toEqual({ base: 0.05, fuel: 0.01, gst: 0, total: 0.06 });
  });
});

describe('local or other city', () => {
  test('the origin city (any of its names, any case) is local; every other city is not', () => {
    expect(courierZone('Sahiwal', 'Sahiwal')).toBe('local');
    expect(courierZone('  sahiwal ', 'Sahiwal')).toBe('local');
    expect(courierZone('SAHIWAL', 'Sahiwal')).toBe('local');
    expect(courierZone('D.G. Khan', 'DG Khan')).toBe('local');
    // Leopards' names only: our own other names for a place no longer count.
    expect(courierZone('Rabwah', 'Chenab Nagar')).toBe('other');
    expect(courierZone('Okara', 'Sahiwal')).toBe('other');
    expect(courierZone('Lahore', 'Sahiwal')).toBe('other');
  });

  test('the same parcel costs more to another city by Express', () => {
    expect(quoteCourier(CONTRACT, { weightGrams: 400, city: 'Sahiwal', originCity: 'Sahiwal' }).chosen.total).toBe(133.4);
    expect(quoteCourier(CONTRACT, { weightGrams: 400, city: 'Karachi', originCity: 'Sahiwal' }).chosen.total).toBe(213.44);
  });
});

describe('the cheapest service', () => {
  test('3 kg within Sahiwal: Express (240 base) beats Economy (400)', () => {
    const quote = quoteCourier(CONTRACT, { weightGrams: 3000, city: 'Sahiwal', originCity: 'Sahiwal' });
    expect(quote.zone).toBe('local');
    expect(quote.chosen.code).toBe('express');
    expect(quote.chosen.total).toBe(320.16);
    expect(quote.services.map((service) => [service.code, service.total])).toEqual([
      ['express', 320.16],
      ['economy', 533.6],
      ['overland', 667],
    ]);
  });

  test('heavier parcels go by Economy, then Overland', () => {
    // 8 kg to Lahore: Express 180 + 7 × 100 = 880; Economy 400 + 3 × 80 = 640; Overland 500.
    expect(quoteCourier(CONTRACT, { weightGrams: 8000, city: 'Lahore', originCity: 'Sahiwal' }).chosen.code).toBe('overland');
    // 6 kg within Sahiwal: Express 120 + 5 × 60 = 420; Economy 480; Overland 500.
    expect(quoteCourier(CONTRACT, { weightGrams: 6000, city: 'Sahiwal', originCity: 'Sahiwal' }).chosen.code).toBe('express');
    // 6 kg to Karachi: Express 680; Economy 480; Overland 500.
    expect(quoteCourier(CONTRACT, { weightGrams: 6000, city: 'Karachi', originCity: 'Sahiwal' }).chosen.code).toBe('economy');
  });

  test('on equal totals the faster service wins', () => {
    const tie: RateCard = {
      ...CONTRACT,
      economy: { ...CONTRACT.economy, slabs: [{ upToGrams: 5000, local: 240, other: 240 }] },
      overland: { ...CONTRACT.overland, slabs: [{ upToGrams: 10000, local: 240, other: 240 }] },
    };
    const quote = quoteCourier(tie, { weightGrams: 3000, city: 'Sahiwal', originCity: 'Sahiwal' });
    expect(quote.services.map((service) => service.total)).toEqual([320.16, 320.16, 320.16]);
    expect(quote.chosen.code).toBe('express');
    const slowerTie = quoteCourier(
      { ...tie, express: { ...CONTRACT.express, extraLocal: 500 } },
      { weightGrams: 3000, city: 'Sahiwal', originCity: 'Sahiwal' },
    );
    expect(slowerTie.chosen.code).toBe('economy');
  });
});

describe('the rates the admin changes', () => {
  test('a changed slab price and percentages are what is charged', () => {
    const changed: RateCard = { ...CONTRACT, express: { ...CONTRACT.express, extraLocal: 70, fuelPercent: 10, gstPercent: 0 } };
    // 120 + 2 × 70 = 260, fuel 26, no GST: 286.
    expect(quoteCourier(changed, { weightGrams: 3000, city: 'Sahiwal', originCity: 'Sahiwal' }).chosen.total).toBe(286);
  });

  test('another origin city changes which customers are local', () => {
    expect(quoteCourier(CONTRACT, { weightGrams: 3000, city: 'Sahiwal', originCity: 'Lahore' }).zone).toBe('other');
  });

  test('slabs the admin added and a step of half a kilogram', () => {
    const fine: RateCard = {
      ...CONTRACT,
      express: { ...CONTRACT.express, slabs: [...CONTRACT.express.slabs, { upToGrams: 2000, local: 150, other: 220 }], extraStepGrams: 500, extraLocal: 25 },
    };
    expect(serviceCharge(fine.express, 1500, 'local').base).toBe(150);
    expect(serviceCharge(fine.express, 2400, 'local').base).toBe(175);
    expect(serviceCharge(fine.express, 2600, 'local').base).toBe(200);
  });
});

const settings: DeliverySettings = { rateCard: CONTRACT, originCity: 'Sahiwal', defaultWeightGrams: 500, freeDeliveryThreshold: 4000, minimumOrderAmount: 0 };

describe('the cart: weight, the default weight, free delivery, rounding', () => {
  test('the weight is each line at its unit weight; a unit without one counts the default per piece', () => {
    expect(
      cartWeight(
        [
          { weightGrams: 250, quantity: 4, packSize: null },
          { weightGrams: null, quantity: 2, packSize: null },
          { weightGrams: null, quantity: 1, packSize: 10 },
        ],
        500,
      ),
    ).toEqual({ grams: 1000 + 1000 + 5000, defaultedLines: 2 });
  });

  test('missing weights use the default weight', () => {
    const quote = quoteDelivery({
      cities: CITIES,
      type: 'delivery',
      city: 'Sahiwal',
      subtotal: 500,
      lines: [{ weightGrams: null, quantity: 6, packSize: null }],
      settings,
    });
    expect(quote.weightGrams).toBe(3000);
    expect(quote.defaultedLines).toBe(1);
    expect(quote.charge).toBe(320.16);
    expect(quote.snapshot).toMatchObject({ city: 'Sahiwal', zone: 'local', weightGrams: 3000, defaultWeightGrams: 500, chosen: 'express', free: false });
  });

  test('a pickup costs nothing; a delivery needs a listed city', () => {
    const lines = [{ weightGrams: 3000, quantity: 1, packSize: null }];
    expect(quoteDelivery({ cities: CITIES, type: 'pickup', city: null, subtotal: 500, lines, settings })).toMatchObject({
      status: 'pickup',
      charge: 0,
      courier: null,
    });
    expect(quoteDelivery({ cities: CITIES, type: 'delivery', city: '', subtotal: 500, lines, settings })).toMatchObject({ status: 'needs_city', charge: null });
    expect(quoteDelivery({ cities: CITIES, type: 'delivery', city: 'Atlantis', subtotal: 500, lines, settings })).toMatchObject({
      status: 'unknown_city',
      charge: null,
    });
  });

  test('with no cities on the list delivery is unavailable (pickup only), even above the free-delivery amount', () => {
    const lines = [{ weightGrams: 3000, quantity: 1, packSize: null }];
    expect(quoteDelivery({ cities: [], type: 'delivery', city: 'Sahiwal', subtotal: 9000, lines, settings })).toMatchObject({
      status: 'unavailable',
      charge: null,
      city: null,
    });
    expect(quoteDelivery({ cities: [], type: 'pickup', city: null, subtotal: 500, lines, settings })).toMatchObject({ status: 'pickup', charge: 0 });
  });

  test("the city is the list's own spelling, and the snapshot keeps Leopards' city id", () => {
    const quote = quoteDelivery({
      cities: [{ name: 'SAHIWAL', id: '475' }],
      type: 'delivery',
      city: 'sahiwal',
      subtotal: 500,
      lines: [{ weightGrams: 1000, quantity: 1, packSize: null }],
      settings,
    });
    expect(quote).toMatchObject({ status: 'priced', city: 'SAHIWAL' });
    expect(quote.snapshot).toMatchObject({ city: 'SAHIWAL', cityId: '475', zone: 'local' });
  });

  test('free from the free-delivery amount: the customer pays nothing, the order keeps what the shop pays', () => {
    const quote = quoteDelivery({
      cities: CITIES,
      type: 'delivery',
      city: 'Lahore',
      subtotal: 4000,
      lines: [{ weightGrams: 3000, quantity: 1, packSize: null }],
      settings,
    });
    expect(quote.charge).toBe(0);
    expect(quote.free).toBe(true);
    expect(quote.snapshot?.services.find((service) => service.code === quote.snapshot?.chosen)?.total).toBeGreaterThan(0);
  });

  test('only the order total is rounded to a whole rupee, the delivery charge kept to the paisa', () => {
    const totals = bill(480, 320.16);
    expect(totals).toMatchObject({ deliveryCharges: 320.16, exactTotal: 800.16, total: 800, roundingAdjustment: -0.16 });
    expect(bill(480, 533.6)).toMatchObject({ exactTotal: 1013.6, total: 1014, roundingAdjustment: 0.4 });
  });
});
