interface ParsedDecimal {
  negative: boolean;
  int: string;
  frac: string;
}

function parse(value: number | string): ParsedDecimal {
  const text = String(value).trim();
  const match = /^([+-])?(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(text);
  if (!match || (match[2] === '' && (match[3] ?? '') === '')) throw new Error(`Not a decimal: ${text}`);
  const digits = `${match[2]}${match[3] ?? ''}`;
  const point = match[2].length + Number(match[4] ?? 0);
  const padded = point <= 0 ? `${'0'.repeat(1 - point)}${digits}` : digits.padEnd(point, '0');
  const split = Math.max(point, 1);
  return {
    negative: match[1] === '-',
    int: padded.slice(0, split).replace(/^0+(?=\d)/, '') || '0',
    frac: padded.slice(split),
  };
}

function format({ negative, int, frac }: ParsedDecimal): string {
  const trimmed = frac.replace(/0+$/, '') || '0';
  return `${negative ? '-' : ''}${int}.${trimmed}`;
}

/**
 * Ruby's `BigDecimal#to_s` (as ActiveSupport formats it): how Rails renders decimal columns in JSON,
 * e.g. 150.00 -> "150.0", 99.50 -> "99.5".
 */
export function rubyDecimalString(value: number | string): string {
  return format(parse(value));
}

/** `BigDecimal#round(places).to_s`: half-up rounding, as the "Rs.x" price range uses. */
export function rubyRoundedDecimalString(value: number | string, places: number): string {
  const decimal = parse(value);
  if (decimal.frac.length <= places) return format(decimal);
  const roundUp = BigInt(Number(decimal.frac[places]) >= 5 ? 1 : 0);
  const kept = BigInt(`${decimal.int}${decimal.frac.slice(0, places)}`) + roundUp;
  const digits = kept.toString().padStart(places + 1, '0');
  return format({
    negative: decimal.negative,
    int: digits.slice(0, digits.length - places),
    frac: digits.slice(digits.length - places),
  });
}

/**
 * Ruby's `Float#round(digits)` (round half up, corrected for the binary representation, so
 * 1.005.round(2) is 1.01). Active Record rounds a float this way to a decimal column's scale before
 * checking numericality.
 */
export function rubyFloatRound(value: number, digits: number): number {
  if (value === 0 || !Number.isFinite(value)) return value;
  const scale = 10 ** digits;
  const scaled = value * scale;
  // C's round(): halves go away from zero.
  let rounded = Math.sign(scaled) * Math.round(Math.abs(scaled));
  if (value > 0) {
    if ((rounded + 0.5) / scale <= value) rounded += 1;
  } else if ((rounded - 0.5) / scale >= value) {
    rounded -= 1;
  }
  return rounded / scale;
}
