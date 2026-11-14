// The cost per piece takes up to 2 decimal places (₨4.66): its columns are numeric(10, 2). The admin
// form, the API and the product import share this rule, and refuse a third decimal instead of
// rounding it away.

export const COST_DECIMALS = 2;

/**
 * Decimal places of a number as typed ("4.660" has 2: trailing zeros don't count; commas are
 * ignored); null when it isn't plain decimal text ("abc", "4e2"), which the number checks report.
 */
export function decimalPlaces(value: string | number): number | null {
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value.replace(/,/g, '').trim();
  const match = /^[+-]?\d*(?:\.(\d*))?$/.exec(text);
  if (!match || !/\d/.test(text)) return null;
  return (match[1] ?? '').replace(/0+$/, '').length;
}

/** Whether a cost as typed has more decimal places than the column keeps. */
export function tooManyCostDecimals(value: string | number): boolean {
  return (decimalPlaces(value) ?? 0) > COST_DECIMALS;
}
