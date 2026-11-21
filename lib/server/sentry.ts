import type { Breadcrumb, ErrorEvent, NodeOptions } from '@sentry/nextjs';

// The website's server errors to Sentry (the mobile app's milestone M0a), only while SENTRY_DSN is
// set: unset, the SDK isn't even loaded (instrumentation.ts). Server only: there is no browser script,
// so the Content-Security-Policy stays as it is, and no source maps are uploaded.
//
// No personal data leaves: the SDK collects none (dataCollection), and every event still loses its
// request headers, cookies, body, query string and user; emails, phone numbers and tokens are blanked in
// its texts. Tracing is off.

const REDACTED = '[redacted]';

const SECRETS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g, // a JWT
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, // an email address
  /(?<!\d)(?:\+92|0092|92|0)[\s.-]?3\d{2}[\s.-]?\d{7}(?!\d)/g, // a Pakistani mobile number
  /\b[A-Za-z0-9_-]{32,}\b/g, // a long token (guest order tokens, reset tokens, keys)
];

/** The text with emails, phone numbers and tokens blanked. */
export function redact(text: string): string {
  return SECRETS.reduce((result, pattern) => result.replace(pattern, REDACTED), text);
}

const withoutQuery = (url: string) => url.split(/[?#]/)[0];

/** Every string inside a value, redacted (objects and arrays walked, at most a few levels deep). */
function redactDeep<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return redact(value) as T;
  if (depth > 5 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, depth + 1)) as T;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactDeep(item, depth + 1)])) as T;
}

export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    event.request = { method: event.request.method, url: event.request.url ? withoutQuery(event.request.url) : undefined };
  }
  delete event.user;
  if (event.message) event.message = redact(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = redact(exception.value);
  }
  if (event.extra) event.extra = redactDeep(event.extra);
  if (event.contexts) event.contexts = redactDeep(event.contexts);
  if (event.tags) event.tags = redactDeep(event.tags);
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);
  return event;
}

/** A breadcrumb keeps its kind and message (redacted); a request keeps only its method, address and status. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const { data, message, ...rest } = breadcrumb;
  const kept: Breadcrumb = { ...rest };
  if (message) kept.message = redact(message);
  if (data) {
    const url = typeof data.url === 'string' ? withoutQuery(data.url) : undefined;
    kept.data = {
      ...(typeof data.method === 'string' && { method: data.method }),
      ...(url && { url }),
      ...(typeof data.status_code === 'number' && { status_code: data.status_code }),
    };
  }
  return kept;
}

/** The SDK's options, or null without SENTRY_DSN (then nothing is sent). */
export function sentryOptions(env: Record<string, string | undefined> = process.env): NodeOptions | null {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) return null;
  return {
    dsn,
    environment: env.VERCEL_ENV || env.NODE_ENV || 'development',
    release: env.VERCEL_GIT_COMMIT_SHA || undefined,
    // Collect no personal data in the first place (Sentry 11's replacement for sendDefaultPii: false);
    // beforeSend still removes what an integration might add.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
    },
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
  };
}
