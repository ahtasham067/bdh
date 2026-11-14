// Runs once when a Next server starts. In production, logs the required environment variables that
// are missing (names only, never values), so a misconfigured deployment shows up in the logs at once.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production') return;
  const { missingEnv } = await import('./lib/server/env-check');
  const missing = missingEnv();
  if (missing.length > 0) {
    console.error(`[config] Missing environment variables: ${missing.join(', ')}. See docs/PRODUCTION_DEPLOYMENT_GUIDE.md.`);
  }
}
