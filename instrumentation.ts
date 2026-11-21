import type { Instrumentation } from 'next';

// Runs once when a Next server starts.
// - With SENTRY_DSN set, server errors go to Sentry (lib/server/sentry.ts: server only, personal data
//   removed); unset, the SDK isn't loaded.
// - In production, logs the required environment variables that are missing (names only, never
//   values), so a misconfigured deployment shows up in the logs at once.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { sentryOptions } = await import('./lib/server/sentry');
  const options = sentryOptions();
  if (options) (await import('@sentry/nextjs')).init(options);

  if (process.env.NODE_ENV !== 'production') return;
  const { missingEnv } = await import('./lib/server/env-check');
  const missing = missingEnv();
  if (missing.length > 0) {
    console.error(`[config] Missing environment variables: ${missing.join(', ')}. See docs/PRODUCTION_DEPLOYMENT_GUIDE.md.`);
  }
}

// Errors Next catches while it answers a request (pages, route handlers, the proxy), to Sentry when it is on.
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || !process.env.SENTRY_DSN?.trim()) return;
  const { captureRequestError } = await import('@sentry/nextjs');
  captureRequestError(error, request, context);
};
