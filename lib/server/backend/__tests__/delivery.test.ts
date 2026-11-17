import { distanceCharge } from '@/lib/delivery-pricing';
import type { RoadDistance } from '@/lib/server/road-distance';
import {
  changedChargeMessage,
  DELIVERY_MESSAGES,
  distanceKm,
  parseDeliverySettingsUpdate,
  parseLocation,
  publicSettings,
  quoteDelivery,
  unavailableMessage,
  type DeliverySettings,
  type EditableDeliverySettings,
} from '../delivery';

// The shop and points around Sahiwal (all moved by the same longitude, so their distances are those of
// the real places), and Lahore.
const SHOP = { lat: 30.6511587, lng: 73.1114003 };
const FARID_TOWN = { lat: 30.67661, lng: 73.052442 };
const RAILWAY_STATION = { lat: 30.65516, lng: 73.075922 };
const LAHORE = { lat: 31.5204, lng: 74.3587 };

const fixed: DeliverySettings = {
  deliveryCharge: 89,
  freeDeliveryThreshold: 4000,
  deliveryPricing: 'flat',
  storeLocation: null,
  deliveryBaseCharge: null,
  deliveryRatePerKm: null,
  deliveryMinCharge: null,
  deliveryMaxKm: null,
  minimumOrderAmount: 0,
  urgentEnabled: false,
  urgentCharge: null,
};
/** ₨50 + ₨25 per km, at least ₨70, within 9 km of the shop. */
const byDistance: DeliverySettings = {
  ...fixed,
  deliveryPricing: 'distance',
  storeLocation: SHOP,
  deliveryBaseCharge: 50,
  deliveryRatePerKm: 25,
  deliveryMinCharge: 70,
  deliveryMaxKm: 9,
};
const urgent = { urgentEnabled: true, urgentCharge: 250 };

/** A road distance that answers `km` (and counts the calls). */
const road = (km: number) => jest.fn(async (): Promise<RoadDistance> => ({ ok: true, km }));
const failing = (reason: 'not_configured' | 'no_route' | 'failed') => jest.fn(async (): Promise<RoadDistance> => ({ ok: false, reason }));
const never = jest.fn(async (): Promise<RoadDistance> => {
  throw new Error('no road distance should be asked for');
});
const quiet = { log: () => {} };

describe('distanceKm', () => {
  test('straight-line kilometres, to 2 decimals', () => {
    expect(distanceKm(SHOP, SHOP)).toBe(0);
    expect(distanceKm(SHOP, RAILWAY_STATION)).toBeCloseTo(3.42, 1);
    expect(distanceKm(SHOP, FARID_TOWN)).toBeCloseTo(6.31, 1);
    expect(distanceKm(SHOP, FARID_TOWN)).toBe(distanceKm(FARID_TOWN, SHOP));
    expect(distanceKm(SHOP, LAHORE)).toBeGreaterThan(150);
  });
});

describe('distanceCharge', () => {
  test('base + rate per km, to the paisa (only the bill total is rounded), never below the minimum', () => {
    expect(distanceCharge(3.2, { baseCharge: 50, ratePerKm: 25, minCharge: 70 })).toBe(130);
    expect(distanceCharge(0.5, { baseCharge: 0, ratePerKm: 25, minCharge: 70 })).toBe(70);
    expect(distanceCharge(4.42, { ratePerKm: 25 })).toBe(110.5);
    expect(distanceCharge(4.42, { baseCharge: 50, ratePerKm: 25, minCharge: null })).toBe(160.5);
    expect(distanceCharge(0, { ratePerKm: 25 })).toBe(0);
  });

  test('exact: 15 × 4.1 km is ₨61.50, the km to a hundredth first', () => {
    expect(distanceCharge(4.1, { ratePerKm: 15 })).toBe(61.5);
    expect(distanceCharge(2.26, { ratePerKm: 25 })).toBe(56.5);
    expect(distanceCharge(4.4249, { ratePerKm: 25 })).toBe(110.5);
  });
});

describe('quoteDelivery', () => {
  test("fixed: the admin's charge, free from the threshold, whatever the pin, without a road distance", async () => {
    expect(await quoteDelivery(1000, null, fixed, never)).toMatchObject({ pricing: 'flat', status: 'priced', charge: 89 });
    expect(await quoteDelivery(4000, LAHORE, fixed, never)).toMatchObject({ status: 'priced', charge: 0, location: null });
  });

  test('by distance without the shop, the rate or the radius is unavailable, never the fixed charge', async () => {
    for (const missing of [{ storeLocation: null }, { deliveryRatePerKm: null }, { deliveryMaxKm: null }]) {
      expect(await quoteDelivery(1000, FARID_TOWN, { ...byDistance, ...missing }, never)).toMatchObject({
        status: 'unavailable',
        charge: null,
        problem: 'not_configured',
      });
    }
    // The base and the minimum may be left out.
    expect(
      await quoteDelivery(1000, RAILWAY_STATION, { ...byDistance, deliveryBaseCharge: null, deliveryMinCharge: null }, road(4), null, quiet),
    ).toMatchObject({
      status: 'priced',
      charge: 100,
    });
  });

  test('by distance: no pin yet; inside the area priced by road', async () => {
    expect(await quoteDelivery(1000, null, byDistance, never)).toMatchObject({ status: 'needs_location', charge: null });
    const roadKm = road(4.4);
    expect(await quoteDelivery(1000, RAILWAY_STATION, byDistance, roadKm)).toMatchObject({
      status: 'priced',
      charge: 160,
      distanceKm: 4.4,
      distanceSource: 'road',
      maxKm: 9,
      location: RAILWAY_STATION,
    });
    expect(roadKm).toHaveBeenCalledWith(SHOP, RAILWAY_STATION);
  });

  test('the area is the circle: inside it the road km are priced even when the road is longer than the radius', async () => {
    expect(await quoteDelivery(1000, FARID_TOWN, byDistance, road(11.2))).toMatchObject({ status: 'priced', charge: 330, distanceKm: 11.2 });
  });

  test('outside the area: the shop confirms the charge, without asking for a road distance', async () => {
    expect(await quoteDelivery(1000, LAHORE, byDistance, never)).toMatchObject({
      status: 'to_confirm',
      charge: null,
      distanceSource: 'straight',
      location: LAHORE,
    });
    expect((await quoteDelivery(1000, LAHORE, byDistance, never)).distanceKm).toBeGreaterThan(150);
  });

  test('no map (no pin coming): the shop confirms the charge', async () => {
    expect(await quoteDelivery(1000, null, byDistance, never, null, { noPin: true })).toMatchObject({ status: 'to_confirm', charge: null, location: null });
    // A pin still wins.
    expect(await quoteDelivery(1000, RAILWAY_STATION, byDistance, road(4), null, { noPin: true })).toMatchObject({ status: 'priced', charge: 150 });
  });

  test('a road distance that fails is priced by the straight line, and logged', async () => {
    for (const reason of ['failed', 'no_route', 'not_configured'] as const) {
      const log = jest.fn();
      const quote = await quoteDelivery(1000, RAILWAY_STATION, byDistance, failing(reason), null, { log });
      expect(quote).toMatchObject({ status: 'priced', distanceSource: 'straight', distanceKm: distanceKm(SHOP, RAILWAY_STATION) });
      expect(quote.charge).toBe(distanceCharge(distanceKm(SHOP, RAILWAY_STATION), { baseCharge: 50, ratePerKm: 25, minCharge: 70 }));
      expect(log).toHaveBeenCalledWith(expect.stringContaining(reason));
    }
  });

  test('the free-delivery amount applies inside the area; outside, the shop confirms whatever the amount', async () => {
    expect(await quoteDelivery(4000, RAILWAY_STATION, byDistance, road(4))).toMatchObject({ status: 'priced', charge: 0 });
    expect(await quoteDelivery(4000, LAHORE, byDistance, never)).toMatchObject({ status: 'to_confirm', charge: null });
  });
});

describe('delivery options', () => {
  test('normal delivery: the mode charge, with the option named', async () => {
    expect(await quoteDelivery(1000, null, fixed, never, 'normal')).toMatchObject({ status: 'priced', charge: 89, option: 'normal' });
    expect(await quoteDelivery(1000, LAHORE, { ...byDistance, ...urgent }, never, 'normal')).toMatchObject({ status: 'to_confirm', option: 'normal' });
  });

  test('urgent delivery: its own charge, never free, inside the area only, off unless offered', async () => {
    expect(await quoteDelivery(5000, null, { ...fixed, ...urgent }, never, 'urgent')).toMatchObject({ status: 'priced', charge: 250 });
    expect(await quoteDelivery(5000, RAILWAY_STATION, { ...byDistance, ...urgent }, road(4), 'urgent')).toMatchObject({ status: 'priced', charge: 250 });
    expect(await quoteDelivery(1000, LAHORE, { ...byDistance, ...urgent }, never, 'urgent')).toMatchObject({
      status: 'unavailable',
      charge: null,
      problem: 'urgent_outside',
    });
    expect(await quoteDelivery(1000, null, fixed, never, 'urgent')).toMatchObject({ status: 'unavailable', problem: 'urgent_off' });
  });
});

describe('parseLocation', () => {
  test('absent, valid (numbers or numeric strings, to 6 decimals) or invalid', () => {
    expect(parseLocation(undefined)).toEqual({ location: null, invalid: false });
    expect(parseLocation('')).toEqual({ location: null, invalid: false });
    expect(parseLocation({ lat: '30.65115871', lng: 73.1114 })).toEqual({ location: { lat: 30.651159, lng: 73.1114 }, invalid: false });
    expect(parseLocation({ lat: 91, lng: 73 })).toEqual({ location: null, invalid: true });
    expect(parseLocation('30.6, 73.1')).toEqual({ location: null, invalid: true });
  });
});

describe('messages', () => {
  test('say what is wrong and the new charge', () => {
    expect(unavailableMessage('urgent_off')).toBe(DELIVERY_MESSAGES.urgentOff);
    expect(unavailableMessage('urgent_outside')).toBe(DELIVERY_MESSAGES.urgentOutside);
    expect(unavailableMessage('not_configured')).toBe(DELIVERY_MESSAGES.notConfigured);
    expect(changedChargeMessage(130)).toBe('The delivery charge for your location is now ₨130. Please check your order and place it again.');
    expect(DELIVERY_MESSAGES.toConfirm).toBe('Delivery charges will be discussed. The shopkeeper will tell you.');
  });
});

describe('publicSettings', () => {
  test('leaves out anything else the settings carry', () => {
    expect(publicSettings({ ...byDistance, fixedDeliveryCharge: 89 } as DeliverySettings)).toEqual(byDistance);
  });
});

describe('parseDeliverySettingsUpdate', () => {
  const current: EditableDeliverySettings = {
    freeDeliveryThreshold: 4000,
    deliveryPricing: 'flat',
    storeLocation: null,
    fixedDeliveryCharge: null,
    deliveryBaseCharge: null,
    deliveryRatePerKm: null,
    deliveryMinCharge: null,
    deliveryMaxKm: null,
    minimumOrderAmount: 0,
    urgentEnabled: false,
    urgentCharge: null,
  };

  test('the free-delivery amount alone, as before', () => {
    expect(parseDeliverySettingsUpdate({ freeDeliveryThreshold: '2500' }, current)).toEqual({ next: { ...current, freeDeliveryThreshold: 2500 }, errors: [] });
    expect(parseDeliverySettingsUpdate({}, current).errors).toEqual([DELIVERY_MESSAGES.threshold]);
  });

  test('a fixed charge: whole rupees, 0 or more', () => {
    expect(parseDeliverySettingsUpdate({ deliveryPricing: 'flat', fixedDeliveryCharge: 120 }, current).next.fixedDeliveryCharge).toBe(120);
    expect(parseDeliverySettingsUpdate({ fixedDeliveryCharge: '12.5' }, current).errors).toEqual([DELIVERY_MESSAGES.fixedCharge]);
  });

  test('by distance: the shop, the radius and the rate; the base and the minimum optional; no road-distance key needed', () => {
    const set = parseDeliverySettingsUpdate(
      {
        deliveryPricing: 'distance',
        storeLocation: { lat: '30.651159', lng: '73.1114' },
        deliveryMaxKm: '9',
        deliveryBaseCharge: '50',
        deliveryRatePerKm: 25,
        deliveryMinCharge: '',
      },
      current,
    );
    expect(set.errors).toEqual([]);
    expect(set.next).toMatchObject({
      deliveryPricing: 'distance',
      storeLocation: { lat: 30.651159, lng: 73.1114 },
      deliveryMaxKm: 9,
      deliveryBaseCharge: 50,
      deliveryRatePerKm: 25,
      deliveryMinCharge: null,
    });
    expect(parseDeliverySettingsUpdate({ deliveryPricing: 'distance', storeLocation: SHOP, deliveryRatePerKm: 25 }, current).errors).toEqual([
      DELIVERY_MESSAGES.distanceNeeds,
    ]);
  });

  test('city zones are no longer a mode', () => {
    expect(parseDeliverySettingsUpdate({ deliveryPricing: 'zones' }, current).errors).toEqual([DELIVERY_MESSAGES.pricing]);
  });

  test('the minimum order amount: whole rupees, 0 or more; it alone needs no free-delivery amount', () => {
    expect(parseDeliverySettingsUpdate({ minimumOrderAmount: 500 }, current)).toEqual({ next: { ...current, minimumOrderAmount: 500 }, errors: [] });
    expect(parseDeliverySettingsUpdate({ minimumOrderAmount: '99.5' }, current).errors).toEqual([DELIVERY_MESSAGES.minimumOrder]);
  });

  test('urgent delivery needs its charge; bad values have their messages', () => {
    expect(parseDeliverySettingsUpdate({ urgentEnabled: true }, current).errors).toEqual([DELIVERY_MESSAGES.urgentNeedsCharge]);
    expect(parseDeliverySettingsUpdate({ urgentEnabled: true, urgentCharge: '250' }, current).next).toMatchObject({ urgentEnabled: true, urgentCharge: 250 });
    expect(parseDeliverySettingsUpdate({ deliveryMaxKm: '0.1', deliveryBaseCharge: '-5', deliveryRatePerKm: 'x' }, current).errors).toEqual([
      DELIVERY_MESSAGES.baseCharge,
      DELIVERY_MESSAGES.rate,
      DELIVERY_MESSAGES.maxKm,
    ]);
  });
});
