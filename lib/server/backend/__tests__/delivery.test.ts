import { distanceCharge } from '@/lib/delivery-pricing';
import type { RoadDistance } from '@/lib/server/road-distance';
import {
  changedChargeMessage,
  DELIVERY_MESSAGES,
  distanceKm,
  outsideAreaMessage,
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
  deliveryRatePerKm: null,
  deliveryMinCharge: null,
  deliveryMaxKm: null,
  minimumOrderAmount: 0,
  zoneCenter: null,
  zoneRadiusKm: null,
  withinCityCharge: null,
  outsideCityCharge: null,
  urgentEnabled: false,
  urgentCharge: null,
};
const byDistance: DeliverySettings = { ...fixed, deliveryPricing: 'distance', storeLocation: SHOP, deliveryRatePerKm: 25, deliveryMinCharge: 70, deliveryMaxKm: 9 };

/** A road distance that answers `km` (and counts the calls). */
function road(km: number) {
  const fn = jest.fn(async (): Promise<RoadDistance> => ({ ok: true, km }));
  return fn;
}
const failing = (reason: 'not_configured' | 'no_route' | 'failed') => jest.fn(async (): Promise<RoadDistance> => ({ ok: false, reason }));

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
  test('the rate per km to the paisa (only the bill total is rounded), never below the minimum', () => {
    expect(distanceCharge(3.2, 25, 70)).toBe(80);
    expect(distanceCharge(1, 25, 70)).toBe(70);
    expect(distanceCharge(4.42, 25, 70)).toBe(110.5);
    expect(distanceCharge(0, 25, 0)).toBe(0);
    // Exact, without floating-point surprises (15 × 4.1 is 61.4999… in floating point).
    expect(15 * 4.1).toBeLessThan(61.5);
    expect(distanceCharge(4.1, 15, 0)).toBe(61.5);
    expect(distanceCharge(2.26, 25, 0)).toBe(56.5);
    expect(distanceCharge(4.4249, 25, 0)).toBe(110.5); // the km to a hundredth first
  });
});

describe('quoteDelivery', () => {
  test("fixed: the admin's charge, free from the threshold, whatever the pin, without a road distance", async () => {
    const route = road(5);
    expect(await quoteDelivery(100, null, fixed, route)).toEqual({ pricing: 'flat', status: 'priced', charge: 89, distanceKm: null, maxKm: null, location: null });
    expect((await quoteDelivery(4000, null, fixed, route)).charge).toBe(0);
    expect((await quoteDelivery(100, LAHORE, { ...fixed, deliveryCharge: 120 }, route)).charge).toBe(120);
    expect((await quoteDelivery(5000, null, { ...fixed, freeDeliveryThreshold: 0 }, route)).charge).toBe(89);
    // The distance settings never apply to a fixed charge.
    expect((await quoteDelivery(100, FARID_TOWN, { ...byDistance, deliveryPricing: 'flat' }, route)).charge).toBe(89);
    expect(route).not.toHaveBeenCalled();
  });

  test('by distance without a complete setup is unavailable, never the fixed charge', async () => {
    expect(await quoteDelivery(100, FARID_TOWN, { ...byDistance, storeLocation: null }, road(3))).toMatchObject({ pricing: 'distance', status: 'unavailable', charge: null, problem: 'not_configured' });
    expect(await quoteDelivery(100, FARID_TOWN, { ...byDistance, deliveryRatePerKm: null }, road(3))).toMatchObject({ status: 'unavailable', charge: null });
  });

  test('by distance: no pin, the road distance priced, beyond the maximum', async () => {
    expect(await quoteDelivery(100, null, byDistance, road(3))).toMatchObject({ pricing: 'distance', status: 'needs_location', charge: null, maxKm: 9 });
    expect(await quoteDelivery(100, RAILWAY_STATION, byDistance, road(4.42))).toMatchObject({ status: 'priced', charge: 110.5, distanceKm: 4.42, location: RAILWAY_STATION });
    expect(await quoteDelivery(100, RAILWAY_STATION, byDistance, road(1.2))).toMatchObject({ status: 'priced', charge: 70, distanceKm: 1.2 });
    // A pin within reach in a straight line but beyond the maximum by road.
    expect(await quoteDelivery(100, FARID_TOWN, byDistance, road(9.5))).toMatchObject({ status: 'outside_area', charge: null, distanceKm: 9.5, maxKm: 9 });
    // Exactly the maximum is inside.
    expect(await quoteDelivery(100, FARID_TOWN, byDistance, road(9))).toMatchObject({ status: 'priced', charge: 225 });
  });

  test('farther than the maximum in a straight line is outside without asking for a road distance', async () => {
    const route = road(1);
    expect(await quoteDelivery(100, LAHORE, byDistance, route)).toMatchObject({ status: 'outside_area', charge: null, maxKm: 9 });
    expect(route).not.toHaveBeenCalled();
  });

  test('a road distance that fails is never priced', async () => {
    for (const reason of ['failed', 'no_route', 'not_configured'] as const) {
      expect(await quoteDelivery(100, FARID_TOWN, byDistance, failing(reason))).toMatchObject({ status: 'unavailable', charge: null, problem: reason, location: FARID_TOWN });
    }
    expect(await quoteDelivery(100, FARID_TOWN, byDistance, road(Number.NaN))).toMatchObject({ status: 'unavailable', charge: null });
    expect(await quoteDelivery(100, FARID_TOWN, byDistance, road(-1))).toMatchObject({ status: 'unavailable', charge: null });
  });

  test('the free-delivery amount applies inside the area only', async () => {
    expect(await quoteDelivery(4000, FARID_TOWN, byDistance, road(7))).toMatchObject({ status: 'priced', charge: 0 });
    expect(await quoteDelivery(4000, FARID_TOWN, byDistance, road(12))).toMatchObject({ status: 'outside_area', charge: null });
  });
});

describe('parseLocation', () => {
  test('absent, valid (numbers or numeric strings, to 6 decimals) or invalid', () => {
    expect(parseLocation(undefined)).toEqual({ location: null, invalid: false });
    expect(parseLocation(null)).toEqual({ location: null, invalid: false });
    expect(parseLocation({ lat: 30.12345678, lng: '73.5' })).toEqual({ location: { lat: 30.123457, lng: 73.5 }, invalid: false });
    for (const bad of [{ lat: 'abc', lng: 73 }, { lat: 30 }, { lat: 91, lng: 73 }, { lat: 30, lng: 181 }, '30,73', [30, 73], { lat: '', lng: '' }]) {
      expect(parseLocation(bad as never)).toEqual({ location: null, invalid: true });
    }
  });
});

describe('messages', () => {
  test('say the limit, the problem and the new charge', () => {
    expect(outsideAreaMessage(9)).toBe("Sorry, we don't deliver to this location yet: we deliver within 9 km of our shop by road.");
    expect(changedChargeMessage(150)).toBe('The delivery charge for your location is now ₨150. Please check your order and place it again.');
    expect(unavailableMessage('failed')).toBe(DELIVERY_MESSAGES.failed);
    expect(unavailableMessage('no_route')).toBe(DELIVERY_MESSAGES.noRoute);
    expect(unavailableMessage('not_configured')).toBe(DELIVERY_MESSAGES.notConfigured);
  });
});

describe('publicSettings', () => {
  test('leaves out anything else the settings carry', () => {
    expect(publicSettings({ ...byDistance, fixedDeliveryCharge: null } as DeliverySettings)).toEqual(byDistance);
  });
});

describe('parseDeliverySettingsUpdate', () => {
  const current: EditableDeliverySettings = {
    freeDeliveryThreshold: 4000,
    deliveryPricing: 'flat',
    storeLocation: null,
    fixedDeliveryCharge: null,
    deliveryRatePerKm: null,
    deliveryMinCharge: null,
    deliveryMaxKm: null,
    minimumOrderAmount: 0,
    zoneCenter: null,
    zoneRadiusKm: null,
    withinCityCharge: null,
    outsideCityCharge: null,
    urgentEnabled: false,
    urgentCharge: null,
  };
  const parse = (params: Record<string, unknown>, from = current, routesReady = true) => parseDeliverySettingsUpdate(params, from, routesReady);

  test('the free-delivery amount alone, as before', () => {
    expect(parse({ freeDeliveryThreshold: '300' })).toEqual({ next: { ...current, freeDeliveryThreshold: 300 }, errors: [] });
    expect(parse({ freeDeliveryThreshold: 'abc' }).errors).toEqual([DELIVERY_MESSAGES.threshold]);
    expect(parse({}).errors).toEqual([DELIVERY_MESSAGES.threshold]);
    expect(parse({ freeDeliveryThreshold: -1 }).errors).toEqual([DELIVERY_MESSAGES.threshold]);
  });

  test('a fixed charge: whole rupees, 0 or more', () => {
    expect(parse({ deliveryPricing: 'flat', fixedDeliveryCharge: '120' }).next).toMatchObject({ deliveryPricing: 'flat', fixedDeliveryCharge: 120 });
    expect(parse({ fixedDeliveryCharge: 0 }).next.fixedDeliveryCharge).toBe(0);
    for (const bad of [-5, 'abc', 12.5, '', null, 100_001]) {
      expect(parse({ fixedDeliveryCharge: bad }).errors).toEqual([DELIVERY_MESSAGES.fixedCharge]);
    }
  });

  test('by distance with the shop, rate, minimum and maximum; the rest is kept', () => {
    const { next, errors } = parse({
      deliveryPricing: 'distance',
      storeLocation: { lat: '30.6511587', lng: 73.1114003 },
      deliveryRatePerKm: '25',
      deliveryMinCharge: 70,
      deliveryMaxKm: '9.5',
    });
    expect(errors).toEqual([]);
    expect(next).toEqual({
      freeDeliveryThreshold: 4000,
      deliveryPricing: 'distance',
      storeLocation: { lat: 30.651159, lng: 73.1114 },
      fixedDeliveryCharge: null,
      deliveryRatePerKm: 25,
      deliveryMinCharge: 70,
      deliveryMaxKm: 9.5,
      minimumOrderAmount: 0,
      zoneCenter: null,
      zoneRadiusKm: null,
      withinCityCharge: null,
      outsideCityCharge: null,
      urgentEnabled: false,
      urgentCharge: null,
    });
    // Moving the shop alone keeps the rest.
    expect(parse({ storeLocation: { lat: 30.7, lng: 73.1 } }, next).next).toEqual({ ...next, storeLocation: { lat: 30.7, lng: 73.1 } });
  });

  test('by distance needs everything, and the server key for road distances', () => {
    expect(parse({ deliveryPricing: 'distance' }).errors).toEqual([DELIVERY_MESSAGES.distanceNeeds]);
    expect(parse({ deliveryPricing: 'distance', storeLocation: { lat: 30, lng: 73 }, deliveryRatePerKm: 25, deliveryMinCharge: 70 }).errors).toEqual([
      DELIVERY_MESSAGES.distanceNeeds,
    ]);
    const complete = { deliveryPricing: 'distance', storeLocation: { lat: 30, lng: 73 }, deliveryRatePerKm: 25, deliveryMinCharge: 70, deliveryMaxKm: 9 };
    expect(parse(complete, current, false).errors).toEqual([DELIVERY_MESSAGES.routesMissing]);
    // Without the key a fixed charge can still be saved.
    expect(parse({ deliveryPricing: 'flat', fixedDeliveryCharge: 100 }, current, false).errors).toEqual([]);
  });

  test('the minimum order amount: whole rupees, 0 or more; it alone needs no free-delivery amount', () => {
    expect(parse({ minimumOrderAmount: '1000' })).toEqual({ next: { ...current, minimumOrderAmount: 1000 }, errors: [] });
    expect(parse({ minimumOrderAmount: 0 }, { ...current, minimumOrderAmount: 500 }).next.minimumOrderAmount).toBe(0);
    expect(parse({ minimumOrderAmount: '1,500' }).next.minimumOrderAmount).toBe(1500);
    for (const bad of [-1, 1.5, 'abc', '', null, 10_000_001, { amount: 5 }]) {
      expect(parse({ minimumOrderAmount: bad }).errors).toEqual([DELIVERY_MESSAGES.minimumOrder]);
    }
  });

  test('the minimum alone can be saved while delivery is by distance, even without the road-distance key', () => {
    const distance: EditableDeliverySettings = { ...current, deliveryPricing: 'distance', storeLocation: SHOP, deliveryRatePerKm: 25, deliveryMinCharge: 70, deliveryMaxKm: 9 };
    expect(parse({ minimumOrderAmount: 800 }, distance, false)).toEqual({ next: { ...distance, minimumOrderAmount: 800 }, errors: [] });
    // A delivery setting sent with it is still checked.
    expect(parse({ minimumOrderAmount: 800, freeDeliveryThreshold: 0 }, distance, false).errors).toEqual([DELIVERY_MESSAGES.routesMissing]);
  });

  test('bad values have their messages', () => {
    expect(parse({ deliveryPricing: 'boats' }).errors).toEqual([DELIVERY_MESSAGES.pricing]);
    expect(parse({ storeLocation: { lat: 95, lng: 73 } }).errors).toEqual([DELIVERY_MESSAGES.storeLocation]);
    expect(parse({ deliveryRatePerKm: -1 }).errors).toEqual([DELIVERY_MESSAGES.rate]);
    expect(parse({ deliveryRatePerKm: 12.5 }).errors).toEqual([DELIVERY_MESSAGES.rate]);
    expect(parse({ deliveryMinCharge: 'x' }).errors).toEqual([DELIVERY_MESSAGES.minCharge]);
    expect(parse({ deliveryMaxKm: 0.4 }).errors).toEqual([DELIVERY_MESSAGES.maxKm]);
    expect(parse({ deliveryMaxKm: 101 }).errors).toEqual([DELIVERY_MESSAGES.maxKm]);
    expect(parse({ deliveryMaxKm: 12.345 }).next.deliveryMaxKm).toBe(12.35);
  });
});


describe('city zones and delivery options (added after the port)', () => {
  // A 9 km circle around the shop: Farid Town (about 6 km) is within, Lahore outside.
  const zones: DeliverySettings = { ...fixed, deliveryPricing: 'zones', zoneCenter: SHOP, zoneRadiusKm: 9, withinCityCharge: 100, outsideCityCharge: 350 };
  const urgent = { urgentEnabled: true, urgentCharge: 250 };
  const never = road(1);

  test('normal delivery: the zone of the pin decides the charge; free from the threshold; no pin, no price', async () => {
    expect(await quoteDelivery(1000, FARID_TOWN, zones, never, 'normal')).toMatchObject({ pricing: 'zones', status: 'priced', charge: 100, zone: 'within', option: 'normal' });
    expect(await quoteDelivery(1000, LAHORE, zones, never, 'normal')).toMatchObject({ status: 'priced', charge: 350, zone: 'outside' });
    expect(await quoteDelivery(5000, LAHORE, zones, never, 'normal')).toMatchObject({ status: 'priced', charge: 0, zone: 'outside' });
    expect(await quoteDelivery(1000, null, zones, never, 'normal')).toMatchObject({ status: 'needs_location', charge: null });
    // An older page without an option: the mode's charge, as normal delivery.
    expect(await quoteDelivery(1000, FARID_TOWN, zones, never)).toMatchObject({ status: 'priced', charge: 100 });
    expect(never).not.toHaveBeenCalled();
  });

  test('urgent delivery: within the city only, its own charge, never free; off unless the admin offers it', async () => {
    expect(await quoteDelivery(5000, FARID_TOWN, { ...zones, ...urgent }, never, 'urgent')).toMatchObject({ status: 'priced', charge: 250, zone: 'within', option: 'urgent' });
    expect(await quoteDelivery(1000, LAHORE, { ...zones, ...urgent }, never, 'urgent')).toMatchObject({ status: 'outside_area', charge: null, zone: 'outside' });
    expect(await quoteDelivery(1000, FARID_TOWN, zones, never, 'urgent')).toMatchObject({ status: 'unavailable', charge: null, problem: 'urgent_off' });
    // With a fixed charge the whole area is the city.
    expect(await quoteDelivery(5000, null, { ...fixed, ...urgent }, never, 'urgent')).toMatchObject({ status: 'priced', charge: 250 });
    expect(await quoteDelivery(1000, null, { ...fixed, ...urgent }, never, 'normal')).toMatchObject({ status: 'priced', charge: 89 });
  });

  test('zones not set up are never priced', async () => {
    expect(await quoteDelivery(1000, FARID_TOWN, { ...zones, outsideCityCharge: null }, never, 'normal')).toMatchObject({ status: 'unavailable', problem: 'not_configured' });
  });

  test('the admin sets the zones and urgent delivery; each needs what it charges', () => {
    const current: EditableDeliverySettings = {
      freeDeliveryThreshold: 4000,
      deliveryPricing: 'flat',
      storeLocation: null,
      fixedDeliveryCharge: null,
      deliveryRatePerKm: null,
      deliveryMinCharge: null,
      deliveryMaxKm: null,
      minimumOrderAmount: 0,
      zoneCenter: null,
      zoneRadiusKm: null,
      withinCityCharge: null,
      outsideCityCharge: null,
      urgentEnabled: false,
      urgentCharge: null,
    };
    const set = parseDeliverySettingsUpdate(
      { deliveryPricing: 'zones', zoneCenter: { lat: '30.6682', lng: '73.1114' }, zoneRadiusKm: '12.5', withinCityCharge: '100', outsideCityCharge: '350', urgentEnabled: true, urgentCharge: '250' },
      current,
      false,
    );
    expect(set.errors).toEqual([]);
    expect(set.next).toMatchObject({ deliveryPricing: 'zones', zoneCenter: { lat: 30.6682, lng: 73.1114 }, zoneRadiusKm: 12.5, withinCityCharge: 100, outsideCityCharge: 350, urgentEnabled: true, urgentCharge: 250 });
    expect(parseDeliverySettingsUpdate({ deliveryPricing: 'zones' }, current, false).errors).toEqual([DELIVERY_MESSAGES.zones]);
    expect(parseDeliverySettingsUpdate({ urgentEnabled: true }, current, false).errors).toEqual([DELIVERY_MESSAGES.urgentNeedsCharge]);
    expect(parseDeliverySettingsUpdate({ zoneRadiusKm: '0.1', withinCityCharge: '-5' }, current, false).errors).toEqual([DELIVERY_MESSAGES.zoneRadius, DELIVERY_MESSAGES.withinCharge]);
  });
});
