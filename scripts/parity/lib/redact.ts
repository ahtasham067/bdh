const JWT = /^eyJ[\w-]*\.[\w-]+\.[\w-]*$/;
const SECRET_KEYS = new Set(['reset_token', 'refreshToken', 'refresh_token']);

/** Recordings may be shared, so tokens never reach disk. */
export function redactJson(value: unknown, key?: string): unknown {
  if (typeof value === 'string') {
    if (JWT.test(value)) return '<jwt>';
    if (key !== undefined && SECRET_KEYS.has(key)) return `<${key}>`;
    return value;
  }
  if (Array.isArray(value)) return value.map((item) => redactJson(item));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, redactJson(item, k)]));
  }
  return value;
}

export function redactSetCookie(cookie: string): string {
  return cookie.replace(/^([^=]+)=([^;]*)/, (_, name: string, value: string) => `${name}=${value ? '<redacted>' : ''}`);
}

export function redactEmailHtml(html: string): string {
  return html.replace(/token=[^"&<\s]+/g, 'token=<reset-token>');
}
