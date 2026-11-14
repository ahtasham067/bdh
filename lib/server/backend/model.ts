import 'server-only';
import { rubyFloatRound } from '@/lib/server/rails-compat/decimal';
import { rubyToI } from '@/lib/server/rails-compat/integer';
import type { ParamValue } from './http';

// --- ActiveModel attribute casting -------------------------------------------------------------

const FALSE_VALUES = new Set(['0', 'f', 'F', 'false', 'FALSE', 'off', 'OFF']);

function blankString(value: unknown): boolean {
  return typeof value === 'string' && value.trim() === '';
}

export function castBoolean(value: ParamValue | undefined): boolean | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return !FALSE_VALUES.has(String(value));
}

export function castInteger(value: ParamValue | undefined): number | null {
  if (value === undefined || value === null || blankString(value)) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return Math.trunc(value);
  if (typeof value === 'string') return rubyToI(value);
  return null;
}

/**
 * Decimal attributes are kept as exact decimal strings (what Postgres numeric accepts). Strings are
 * read like BigDecimal.interpret_loosely: the leading number, "0" when there is none.
 */
export function castDecimal(value: ParamValue | undefined): string | null {
  if (value === undefined || value === null || blankString(value)) return null;
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'string') {
    const match = /^\s*([+-]?)(\d+(?:_\d+)*)?(?:\.(\d+(?:_\d+)*))?(?:[eE]([+-]?\d+))?/.exec(value);
    if (!match || (match[2] === undefined && match[3] === undefined)) return match?.[1] === '-' ? '-0' : '0';
    const [, sign, whole, fraction, exponent] = match;
    const number = `${sign}${(whole ?? '0').replace(/_/g, '')}${fraction ? `.${fraction.replace(/_/g, '')}` : ''}`;
    return exponent ? `${number}e${exponent}` : number;
  }
  return null;
}

export function castString(value: ParamValue | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 't' : 'f';
  return null;
}

// --- Numericality as ActiveModel checks the raw (before type cast) value ----------------------

/** Kernel.Float: surrounding whitespace, single underscores between digits, exponents. */
export function parseRubyFloat(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^[+-]?(\d+(_\d+)*)?(\.\d+(_\d+)*)?([eE][+-]?\d+)?$/.test(trimmed) || !/\d/.test(trimmed)) return undefined;
  const number = Number(trimmed.replace(/_/g, ''));
  return Number.isNaN(number) ? undefined : number;
}

export function numericValue(raw: ParamValue | undefined): number | undefined {
  if (typeof raw === 'number') return raw;
  if (typeof raw !== 'string') return undefined;
  if (/^[+-]?\d+$/.test(raw)) return Number(raw);
  if (/^[+-]?0[xX]/.test(raw)) return undefined;
  return parseRubyFloat(raw);
}

// --- Errors with Rails' default messages ---------------------------------------------------------

export const MESSAGES = {
  blank: "can't be blank",
  taken: 'has already been taken',
  notANumber: 'is not a number',
  inclusion: 'is not included in the list',
  required: 'must exist',
  invalid: 'is invalid',
  greaterThan: (count: number) => `must be greater than ${count}`,
  greaterThanOrEqualTo: (count: number) => `must be greater than or equal to ${count}`,
  tooShort: (count: number) => `is too short (minimum is ${count} characters)`,
  passwordTooLong: 'is too long',
};

/** ActiveSupport's humanize for attribute names: selling_price -> "Selling price", category_id -> "Category". */
export function humanize(attribute: string): string {
  const words = attribute.replace(/_id$/, '').replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export class Errors {
  private items: Array<{ attribute: string; message: string }> = [];

  add(attribute: string, message: string): void {
    this.items.push({ attribute, message });
  }

  get empty(): boolean {
    return this.items.length === 0;
  }

  fullMessages(): string[] {
    return this.items.map(({ attribute, message }) => (attribute === 'base' ? message : `${humanize(attribute)} ${message}`));
  }

  /**
   * `validates attr, numericality: { ... }` on the raw value. `scale` is the decimal column's: Active
   * Record rounds a non-integer to it before comparing (so "0.004" is not greater than 0, "0.005" is).
   */
  numericality(
    attribute: string,
    raw: ParamValue | undefined,
    options: { greaterThan?: number; greaterThanOrEqualTo?: number; allowBlank?: boolean; allowNil?: boolean; scale?: number },
  ): void {
    if (options.allowNil && (raw === null || raw === undefined)) return;
    if (options.allowBlank && (raw === null || raw === undefined || blankString(raw))) return;
    let number = numericValue(raw);
    if (number === undefined) {
      this.add(attribute, MESSAGES.notANumber);
      return;
    }
    if (options.scale !== undefined && !Number.isInteger(number)) number = rubyFloatRound(number, options.scale);
    if (options.greaterThan !== undefined && !(number > options.greaterThan)) this.add(attribute, MESSAGES.greaterThan(options.greaterThan));
    if (options.greaterThanOrEqualTo !== undefined && !(number >= options.greaterThanOrEqualTo)) {
      this.add(attribute, MESSAGES.greaterThanOrEqualTo(options.greaterThanOrEqualTo));
    }
  }

  presence(attribute: string, value: unknown): void {
    if (value === null || value === undefined || value === false || blankString(value)) this.add(attribute, MESSAGES.blank);
  }
}

export function isRailsBlank(value: unknown): boolean {
  return value === null || value === undefined || value === false || blankString(value);
}
