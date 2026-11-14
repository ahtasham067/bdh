const PLACEHOLDER = /\{\{(\w+)\}\}/g;

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (_, name: string) => {
    if (!(name in vars)) throw new Error(`Unknown variable {{${name}}}`);
    return vars[name];
  });
}

/** Replaces `{{var}}` in strings and object keys, recursively. */
export function interpolate<T>(value: T, vars: Record<string, string>): T {
  if (typeof value === 'string') return fill(value, vars) as T;
  if (Array.isArray(value)) return value.map((item) => interpolate(item, vars)) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [fill(key, vars), interpolate(item, vars)]),
    ) as T;
  }
  return value;
}

/** Dot-path lookup (`orders.0.id`). */
export function getPath(value: unknown, path: string): unknown {
  let current: unknown = value;
  for (const part of path.split('.').filter(Boolean)) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}
