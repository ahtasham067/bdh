import { fromPaisa, toPaisa } from './money';

// The distance-based delivery charge rule, shared by the server (lib/server/backend/delivery.ts, which
// alone prices orders) and the admin's settings page (its "for example" line).

export interface DistanceRule {
  /** Charged on every delivery by distance (0 or null: none). */
  baseCharge?: number | null;
  ratePerKm: number;
  /** The least a delivery by distance costs (0 or null: no minimum). */
  minCharge?: number | null;
}

/**
 * The charge for a distance: the base charge plus the rate per km times the km (to a hundredth of a
 * km), to the paisa, never below the minimum. It isn't rounded to whole rupees: only the bill's total
 * is (lib/bill.ts).
 */
export function distanceCharge(km: number, { baseCharge, ratePerKm, minCharge }: DistanceRule): number {
  // In hundredths of a km, so 15 × 4.1 km is exactly ₨61.50, not 61.4999….
  const perKm = Math.round((toPaisa(ratePerKm) * Math.round(km * 100)) / 100);
  return Math.max(minCharge ?? 0, fromPaisa(toPaisa(baseCharge ?? 0) + perKm));
}
