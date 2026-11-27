// Weights in whole grams: a product's weight per piece and per pack, the admin's default weight and the
// courier rate card's slab limits. Typed in grams or kilograms (the forms' g / kg selector), always
// stored and added up as whole grams, never as floating-point kilograms. Shared by the browser and the
// server; it imports nothing.

export type WeightUnit = 'g' | 'kg';

export const WEIGHT_UNITS: readonly WeightUnit[] = ['g', 'kg'];

/** A weight a product or a default may have: 1 g to 100 kg. */
export const WEIGHT_LIMITS = { minGrams: 1, maxGrams: 100_000 } as const;

export const WEIGHT_MESSAGES = {
  grams: 'Enter the weight in whole grams, from 1 g to 100 kg.',
  kilograms: 'Enter the weight in kilograms with at most 3 decimals, from 0.001 kg to 100 kg.',
} as const;

const NUMBER = /^(\d+)(?:\.(\d+))?$/;

/**
 * A typed weight as whole grams: null when blank, NaN when it isn't a weight (not a number, a fraction of
 * a gram, more than 3 decimals of a kilogram, or outside `limits`). Exact: "1.25" kg is 1250 g.
 */
export function toGrams(
  value: string | number | null | undefined,
  unit: WeightUnit,
  limits: { minGrams: number; maxGrams: number } = WEIGHT_LIMITS,
): number | null {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/,/g, '').trim();
  if (text === '') return null;
  const match = NUMBER.exec(text);
  if (!match) return Number.NaN;
  const whole = match[1];
  const fraction = match[2] ?? '';
  let grams: number;
  if (unit === 'g') {
    if (fraction.replace(/0+$/, '') !== '') return Number.NaN;
    grams = Number(whole);
  } else {
    const digits = fraction.replace(/0+$/, '');
    if (digits.length > 3) return Number.NaN;
    grams = Number(whole) * 1000 + Number(digits.padEnd(3, '0') || '0');
  }
  if (!Number.isSafeInteger(grams) || grams < limits.minGrams || grams > limits.maxGrams) return Number.NaN;
  return grams;
}

/** What is wrong with a typed weight, or null (blank is fine when `optional`). */
export function weightProblem(value: string, unit: WeightUnit, { optional = true }: { optional?: boolean } = {}): string | null {
  const grams = toGrams(value, unit);
  if (grams === null) return optional ? null : unit === 'g' ? WEIGHT_MESSAGES.grams : WEIGHT_MESSAGES.kilograms;
  return Number.isNaN(grams) ? (unit === 'g' ? WEIGHT_MESSAGES.grams : WEIGHT_MESSAGES.kilograms) : null;
}

/** "250 g", "1 kg", "1.25 kg": grams as people read them (kilograms from 1 kg). */
export function formatWeight(grams: number): string {
  if (!Number.isFinite(grams)) return '';
  if (Math.abs(grams) < 1000) return `${grams} g`;
  return `${Number((grams / 1000).toFixed(3))} kg`;
}

/** A stored weight as the form shows it: kilograms from 1 kg when that is exact, else grams; blank for none. */
export function weightInputFrom(grams: number | null | undefined): { value: string; unit: WeightUnit } {
  if (grams === null || grams === undefined || !Number.isFinite(grams)) return { value: '', unit: 'g' };
  if (grams >= 1000) return { value: String(Number((grams / 1000).toFixed(3))), unit: 'kg' };
  return { value: String(grams), unit: 'g' };
}

/** A whole number of grams from the API (a number or a numeric string), or null. */
export function gramsOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const grams = Number(value);
  return Number.isSafeInteger(grams) && grams > 0 ? grams : null;
}

/** A weight as a form keeps it while it is typed: the text and its unit. */
export interface WeightDraft {
  value: string;
  unit: WeightUnit;
}

export const EMPTY_WEIGHT: WeightDraft = { value: '', unit: 'g' };

/** A form's weight as whole grams: null when blank, NaN when it isn't a weight. */
export function draftGrams(draft: WeightDraft, limits?: { minGrams: number; maxGrams: number }): number | null {
  return toGrams(draft.value, draft.unit, limits);
}

/** A form's weight as the API takes it: whole grams as text, '' for none, the text as typed when it isn't a weight. */
export function draftGramsParam(draft: WeightDraft): string {
  const grams = draftGrams(draft);
  return grams === null ? '' : Number.isNaN(grams) ? draft.value : String(grams);
}
