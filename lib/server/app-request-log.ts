import { isAppVersion } from '@/lib/app-version';

// The mobile app sends `X-App-Platform` (ios | android) and `X-App-Version` (1.2.0) on every call (the
// app's API contract, milestone M0a). proxy.ts logs them, one line per app request, so the logs show
// which app versions still call which routes before an old route is retired. Only these values, the
// method and the route's path are logged: never the query, a body, a token or the caller's address.
// Website requests carry no such header and never reach the proxy.

/** A path segment logged as it is: route words and slugs. Ids and anything else are replaced. */
const PLAIN_SEGMENT = /^[a-z0-9][a-z0-9._-]{0,59}$/i;

export interface AppRequestEntry {
  platform: 'ios' | 'android' | 'other';
  /** The app's version, or `invalid` / `missing`. */
  version: string;
  method: string;
  /** The path with numeric ids as `:id` and unusual segments (tokens) as `:value`. */
  path: string;
}

/** The route without values that could identify someone: `/api/orders/123/guest` → `/api/orders/:id/guest`. */
export function loggedPath(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) => {
      if (segment === '') return segment;
      if (/^\d+$/.test(segment)) return ':id';
      return PLAIN_SEGMENT.test(segment) ? segment : ':value';
    })
    .join('/')
    .slice(0, 200);
}

/**
 * Whether a request comes from the mobile app: it carries `X-App-Platform`, whatever its value (an empty
 * one too). The website never sends it. Besides the log line, it keeps app orders from Meta's Conversions
 * API (app/api/orders/route.ts); a browser sending it only turns that off for itself.
 */
export const isAppRequest = (headers: Headers) => headers.get('x-app-platform') !== null;

/** What to log for a request, or null when it isn't the app's (no `X-App-Platform`). */
export function appRequestEntry(headers: Headers, method: string, pathname: string): AppRequestEntry | null {
  if (!isAppRequest(headers)) return null;
  const rawPlatform = headers.get('x-app-platform') ?? '';
  const platform = rawPlatform.trim().toLowerCase();
  const rawVersion = headers.get('x-app-version')?.trim() ?? '';
  return {
    platform: platform === 'ios' || platform === 'android' ? platform : 'other',
    version: isAppVersion(rawVersion) ? rawVersion : rawVersion ? 'invalid' : 'missing',
    method: /^[A-Z]{1,10}$/.test(method) ? method : 'OTHER',
    path: loggedPath(pathname),
  };
}

export const appRequestLine = (entry: AppRequestEntry) => `[app] ${JSON.stringify(entry)}`;
