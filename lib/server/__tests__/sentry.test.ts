import type { ErrorEvent } from '@sentry/nextjs';
import { redact, scrubBreadcrumb, scrubEvent, sentryOptions } from '../sentry';

test('off without SENTRY_DSN; on with it, collecting no personal data', () => {
  expect(sentryOptions({})).toBeNull();
  expect(sentryOptions({ SENTRY_DSN: '  ' })).toBeNull();
  const options = sentryOptions({ SENTRY_DSN: 'https://key@o1.ingest.sentry.io/2', VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: 'abc123' });
  expect(options).toMatchObject({ dsn: 'https://key@o1.ingest.sentry.io/2', environment: 'production', release: 'abc123' });
  expect(options?.dataCollection).toMatchObject({
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    stackFrameVariables: false,
  });
  expect(options).not.toHaveProperty('tracesSampleRate');
});

test('emails, phone numbers and tokens are blanked; other text stays', () => {
  const text =
    'Order 128 for ali@example.com, phone 0300 1234567 / +92 300-1234567 / 923001234567, ' +
    'Bearer abc.def.ghi, eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl, guest a3f9c2e1b4d5f6a7b8c9d0e1f2a3b4c5d6e7';
  const clean = redact(text);
  expect(clean).toContain('Order 128 for');
  for (const secret of ['ali@example.com', '1234567', 'abc.def.ghi', 'eyJhbGci', 'a3f9c2e1b4d5']) expect(clean).not.toContain(secret);
  expect(redact('Price ₨1250 for 12 pieces, stock 300')).toBe('Price ₨1250 for 12 pieces, stock 300');
});

test('an event keeps the error, never the request data, the user or secrets in its texts', () => {
  const event = {
    type: undefined,
    message: 'Login failed for sara@example.com',
    exception: { values: [{ type: 'Error', value: 'No user with phone 03007654321' }] },
    request: {
      method: 'POST',
      url: 'https://shop.example.com/api/orders/7/guest?t=secret',
      headers: { authorization: 'Bearer token' },
      cookies: { session: 'x' },
      data: '{"token":"x"}',
      query_string: 't=secret',
    },
    user: { id: '5', email: 'sara@example.com', ip_address: '203.0.113.7' },
    extra: { body: { email: 'sara@example.com' } },
    tags: { route: '/api/orders/[id]/guest' },
    breadcrumbs: [{ category: 'fetch', data: { url: 'https://api.example.com/x?key=abc', method: 'GET', status_code: 500, body: 'secret' } }],
  } as unknown as ErrorEvent;
  const clean = scrubEvent(event);
  expect(clean.request).toEqual({ method: 'POST', url: 'https://shop.example.com/api/orders/7/guest' });
  expect(clean.user).toBeUndefined();
  expect(JSON.stringify(clean)).not.toMatch(/sara@example\.com|03007654321|secret|Bearer token|203\.0\.113\.7/);
  expect(clean.exception?.values?.[0].type).toBe('Error');
  expect(clean.tags).toEqual({ route: '/api/orders/[id]/guest' });
  expect(clean.breadcrumbs?.[0].data).toEqual({ method: 'GET', url: 'https://api.example.com/x', status_code: 500 });
});

test('a breadcrumb without data keeps its kind and its message, redacted', () => {
  expect(scrubBreadcrumb({ category: 'console', level: 'info', message: 'sent to 03001234567' })).toEqual({
    category: 'console',
    level: 'info',
    message: 'sent to [redacted]',
  });
});
