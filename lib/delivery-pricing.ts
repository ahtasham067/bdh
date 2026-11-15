import { fromPaisa, toPaisa } from './money';

// The distance-based delivery charge rule, shared by the server (lib/server/backend/delivery.ts, which
// alone prices orders) and the admin's settings page (its "for example" line).

/**
 * The charge for a road distance: the rate per km times the km (to a hundredth of a km), to the paisa,
 * never below the minimum. It isn't rounded to whole rupees: only the bill's total is (lib/bill.ts).
 */
export function distanceCharge(km: number, ratePerKm: number, minCharge: number): number {
  // In hundredths of a km, so 15 × 4.1 km is exactly ₨61.50, not 61.4999….
  return Math.max(minCharge, fromPaisa(Math.round(toPaisa(ratePerKm) * Math.round(km * 100) / 100)));
}
