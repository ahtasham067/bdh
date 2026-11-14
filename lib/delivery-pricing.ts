// The distance-based delivery charge rule, shared by the server (lib/server/backend/delivery.ts, which
// alone prices orders) and the admin's settings page (its "for example" line).

/** The charge for a road distance: the rate per km, never below the minimum, in whole rupees. */
export function distanceCharge(km: number, ratePerKm: number, minCharge: number): number {
  // In hundredths of a km first, so 15 × 4.1 km is 61.5 (₨62), not 61.4999… (₨61).
  return Math.max(minCharge, Math.round((ratePerKm * Math.round(km * 100)) / 100));
}
