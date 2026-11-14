import { APPROXIMATIONS } from './transliterations';

const NON_ASCII = /[^\x00-\x7f]/u;

/**
 * ActiveSupport's `String#parameterize`, which generates product slugs: NFC-normalize, transliterate
 * with I18n's table (anything unknown becomes "?"), collapse other characters into "-", downcase.
 * Names in scripts without a table entry (e.g. Urdu) end up as "".
 */
export function parameterize(value: string): string {
  const transliterated = NON_ASCII.test(value)
    ? Array.from(value.normalize('NFC'), (char) => (NON_ASCII.test(char) ? APPROXIMATIONS[char] ?? '?' : char)).join('')
    : value;
  return transliterated
    .replace(/[^a-z0-9\-_]+/gi, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}
