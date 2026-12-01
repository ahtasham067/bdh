import 'server-only';
import { COURIER_SERVICES, type CourierServiceCode, type CourierZone, type RateCard, type ServiceRates } from '@/lib/courier-rate-card';
import { fromPaisa, percentOf, toPaisa } from '@/lib/money';
import { sameCityName } from '@/lib/delivery-cities';

// What the courier charges for a parcel (Leopards COD tariff, the owner's contract, Appendix B), from the
// rate card the admin keeps (store_settings.courier_rate_card, lib/courier-rate-card.ts). Pure: no
// database, no clock. Server only: the browser shows the amounts the server quotes, never works them out.
//
// THE FORMULA, the one place it is written (change it here and in lib/server/__tests__/courier-tariff.test.ts):
//
//   base  = the price of the first slab whose limit the parcel doesn't exceed ("up to 500 g"); above the
//           last slab, the last slab's price plus the step price for every started step beyond it:
//             base = last slab price + ceil((weight − last limit) / step) × step price
//   fuel  = base × fuel %
//   GST   = (base + fuel) × GST %
//   total = base + fuel + GST
//
// The prices are the zone's: "local" when the customer's city is the origin city (the shop's own,
// Sahiwal by default), "other" for every other city. Amounts are whole paisa: fuel and GST are rounded
// half up to the paisa (lib/money.ts percentOf); the order's total alone is rounded to a whole rupee
// later (lib/bill.ts). All three services are priced and the cheapest total is charged; on equal totals
// the faster service wins.
//
// Example (the contract's card, 3 kg within Sahiwal): Express 120 + ceil(2000 / 1000) × 60 = 240 base,
// fuel 36, GST 44.16, total 320.16; Economy 400 base, total 533.60; Overland 500 base, total 667.00:
// Express is charged, ₨320.16.

export interface ServiceCharge {
  code: CourierServiceCode;
  /** The courier's name and transit time (admin only). */
  name: string;
  transit: string;
  /** Rupees, to the paisa. */
  base: number;
  fuel: number;
  gst: number;
  total: number;
}

export interface CourierQuote {
  zone: CourierZone;
  weightGrams: number;
  /** Every service, in speed order. */
  services: ServiceCharge[];
  /** The cheapest (the faster one on a tie). */
  chosen: ServiceCharge;
}

/** The base charge in paisa: the weight's slab price, or the last slab's plus the started steps above it. */
function basePaisa(rates: ServiceRates, weightGrams: number, zone: CourierZone): number {
  const price = (local: number, other: number) => toPaisa(zone === 'local' ? local : other);
  for (const slab of rates.slabs) {
    if (weightGrams <= slab.upToGrams) return price(slab.local, slab.other);
  }
  const last = rates.slabs[rates.slabs.length - 1];
  const steps = Math.ceil((weightGrams - last.upToGrams) / rates.extraStepGrams);
  return price(last.local, last.other) + steps * price(rates.extraLocal, rates.extraOther);
}

/** One service's charge for a parcel of `weightGrams` (at least 1 g) in a zone: base, fuel, GST, total. */
export function serviceCharge(rates: ServiceRates, weightGrams: number, zone: CourierZone): Omit<ServiceCharge, 'code' | 'name' | 'transit'> {
  const grams = Math.max(1, Math.ceil(weightGrams));
  const base = basePaisa(rates, grams, zone);
  const fuel = percentOf(base, rates.fuelPercent);
  const gst = percentOf(base + fuel, rates.gstPercent);
  return { base: fromPaisa(base), fuel: fromPaisa(fuel), gst: fromPaisa(gst), total: fromPaisa(base + fuel + gst) };
}

/** Which prices apply: the origin city's own (by name, case, dots and spaces aside: "SAHIWAL" is Sahiwal), or everyone else's. */
export function courierZone(city: string, originCity: string): CourierZone {
  return sameCityName(city, originCity) ? 'local' : 'other';
}

/** Every service's charge for a parcel to `city`, and the one to charge (the cheapest; the faster on a tie). */
export function quoteCourier(card: RateCard, { weightGrams, city, originCity }: { weightGrams: number; city: string; originCity: string }): CourierQuote {
  const zone = courierZone(city, originCity);
  const services = COURIER_SERVICES.map((service): ServiceCharge => ({
    code: service.code,
    name: service.name,
    transit: service.transit,
    ...serviceCharge(card[service.code], weightGrams, zone),
  }));
  // COURIER_SERVICES is in speed order, so only a strictly cheaper total replaces the faster one.
  const chosen = services.reduce((best, service) => (toPaisa(service.total) < toPaisa(best.total) ? service : best));
  return { zone, weightGrams: Math.max(1, Math.ceil(weightGrams)), services, chosen };
}
