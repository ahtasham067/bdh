/**
 * Ruby's `String#to_i`, which Rails applies to ids in URLs and to integer params: leading whitespace
 * and sign, then digits (single underscores between digits allowed); "12abc" -> 12, "abc" -> 0.
 */
export function rubyToI(value: unknown): number {
  if (typeof value === 'number') return Math.trunc(value) || 0;
  if (typeof value !== 'string') return 0;
  const match = /^\s*([+-]?)(\d+(?:_\d+)*)/.exec(value);
  if (!match) return 0;
  const magnitude = Number(match[2].replace(/_/g, ''));
  return match[1] === '-' && magnitude !== 0 ? -magnitude : magnitude;
}
