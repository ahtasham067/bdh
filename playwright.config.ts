import { defineConfig } from '@playwright/test';
import { ORDER_TUTORIAL_SEEN_KEY } from './lib/order-tutorial';

const baseURL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';

// End-to-end flows against a running stack: `npm run parity:serve -- --stack candidate` (or baseline).
// Tests share the seeded data, so they run one at a time and each file starts from a reset.
export default defineConfig({
  testDir: './e2e',
  // The courier's city list is the tests' own stub (e2e/support.ts TEST_CITIES), given before the run and
  // removed after it: the seed has no cities.
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  outputDir: 'tmp/e2e/results',
  use: {
    baseURL,
    // The first-visit popup about the ordering tutorial counts as already shown, so it never covers what
    // a test clicks; e2e/order-tutorial.spec.ts starts without it.
    storageState: { cookies: [], origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: ORDER_TUTORIAL_SEEN_KEY, value: '1' }] }] },
    // The production build registers the service worker (public/sw.js); it is kept out of every test but
    // e2e/pwa.spec.ts, so `page.route` sees each request as before.
    serviceWorkers: 'block',
    // The system Chrome, so no browser download is needed; E2E_CHANNEL= uses Playwright's Chromium.
    channel: process.env.E2E_CHANNEL ?? 'chrome',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
