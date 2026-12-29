// A credential or setting as an environment variable holds it, cleaned of what a paste adds by
// mistake: surrounding spaces and line breaks, one matching pair of surrounding quotes (Vercel stores a
// value pasted as "abc" with its quotes, unlike .env files) and invisible zero-width characters.
// Nothing inside the value changes otherwise. Undefined or blank gives undefined.

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const QUOTE_PAIRS: Record<string, string> = { '"': '"', "'": "'", '`': '`', '\u201C': '\u201D', '\u2018': '\u2019' };

export function envValue(raw: string | undefined | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let value = raw.replace(ZERO_WIDTH, '').trim();
  const close = QUOTE_PAIRS[value[0] ?? ''];
  if (close && value.length >= 2 && value.endsWith(close)) value = value.slice(1, -1).trim();
  return value || undefined;
}
