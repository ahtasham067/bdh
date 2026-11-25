import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CLOUDINARY_URL, LOG_DIR, NEXT_HOST, NEXT_PORT, NEXT_URL, PAYFAST_URL, REPO_ROOT, RESEND_URL, ROUTES_URL, supabaseStack } from '../config.ts';
import { MOCK_PAYFAST } from './mock-payfast.ts';
import { run } from './exec.ts';
import { MOCK_CLOUD } from './mock-cloudinary.ts';
import { MOCK_WHATSAPP } from './mock-routes.ts';

export interface ManagedProcess {
  name: string;
  child: ChildProcess;
  logFile: string;
}

const NEXT_BIN = path.join(REPO_ROOT, 'node_modules', '.bin', 'next');

/**
 * Environment of the Next.js server under test: the local Supabase stack, and mocks for Resend,
 * Cloudinary (the SDK reads upload_prefix from CLOUDINARY_URL) and Google Routes (road distances),
 * so nothing leaves the machine. The map script is stubbed by the end-to-end tests (e2e/support.ts).
 * Next never overrides a variable that is already set, even to an empty string, so the real
 * credentials in .env.local cannot reach a test run.
 */
export function nextEnv(): NodeJS.ProcessEnv {
  const supabase = supabaseStack();
  return {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    SUPABASE_URL: supabase.API_URL,
    SUPABASE_SECRET_KEY: supabase.SECRET_KEY,
    SUPABASE_PUBLISHABLE_KEY: supabase.PUBLISHABLE_KEY,
    AUTH_INTERNAL_EMAIL_DOMAIN: 'accounts.example.com',
    RESEND_API_KEY: 're_parity_mock',
    RESEND_BASE_URL: RESEND_URL,
    // The base of reset links and canonical URLs, as recorded in the golden master.
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
    CONTACT_EMAIL_TO: 'shop@example.com',
    // Every test request comes from one address: per-address rate limits x100 (per-account limits,
    // which the security tests exercise, are not scaled). Never set in production.
    RATE_LIMIT_IP_SCALE: '100',
    DELIVERY_STANDARD_CHARGE: '89',
    // Google Routes (road distances) and Places (the checkout's place search): the same mock server
    // answers both, with the server key. The browser key only lets the map try to load: the e2e tests
    // answer maps.googleapis.com with a stand-in script (e2e/support.ts stubGoogleMaps).
    GOOGLE_MAPS_SERVER_API_KEY: 'maps-server-parity-mock',
    GOOGLE_ROUTES_API_BASE: ROUTES_URL,
    GOOGLE_PLACES_API_BASE: ROUTES_URL,
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: 'maps-browser-parity-mock',
    NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID: 'parity-map-id',
    // The mobile app's update prompts (GET /api/app/config): iOS set, Android unset, whatever the shell holds.
    APP_IOS_LATEST_VERSION: '1.3.0',
    APP_IOS_MINIMUM_VERSION: '1.0.0',
    APP_IOS_STORE_URL: 'https://apps.apple.com/app/id0000000000',
    APP_ANDROID_LATEST_VERSION: '',
    APP_ANDROID_MINIMUM_VERSION: '',
    APP_ANDROID_STORE_URL: '',
    APP_UPDATE_MESSAGE: 'Please update the app to place an order.',
    // Links that open the iOS app (/.well-known/apple-app-site-association): a made-up Team ID.
    APPLE_TEAM_ID: 'ABCDE12345',
    // Never report the test stack's errors to Sentry.
    SENTRY_DSN: '',
    // WhatsApp order confirmation: the same mock server stands in for Meta's Graph API.
    WHATSAPP_TOKEN: MOCK_WHATSAPP.token,
    WHATSAPP_PHONE_NUMBER_ID: MOCK_WHATSAPP.phoneNumberId,
    WHATSAPP_BUSINESS_ACCOUNT_ID: MOCK_WHATSAPP.businessAccountId,
    WHATSAPP_APP_SECRET: MOCK_WHATSAPP.appSecret,
    WHATSAPP_VERIFY_TOKEN: MOCK_WHATSAPP.verifyToken,
    WHATSAPP_TEMPLATE_NAME: 'order_confirmation',
    WHATSAPP_TEMPLATE_LANG: 'en',
    WHATSAPP_API_BASE: ROUTES_URL,
    // Online payment: PayFast's sandbox, played by a mock (lib/mock-payfast.ts), with its fake keys. Its
    // origin is also the CSP's form-action, so the build must see it too.
    PAYFAST_ENABLED: 'true',
    PAYFAST_MODE: 'sandbox',
    PAYFAST_MERCHANT_ID: MOCK_PAYFAST.merchantId,
    PAYFAST_SECURED_KEY: MOCK_PAYFAST.securedKey,
    PAYFAST_MERCHANT_NAME: 'Bharawan Di Hatti (test)',
    PAYFAST_API_BASE: PAYFAST_URL,
    PAYFAST_STATUS_API_BASE: `${PAYFAST_URL}/status`,
    PAYMENT_TIMEOUT_MINUTES: '30',
    // A fake value for the test stack only (gitleaks would take any long value named *SECRET for a key).
    CRON_SECRET: 'cron-parity-secret-0123456789abcdef', // gitleaks:allow
    // Idempotency-Key replays (the mobile app's safe retries): a throwaway key for each start, never committed.
    IDEMPOTENCY_SECRET: randomBytes(32).toString('base64'),
    // Courier booking against the in-process mock (lib/server/courier/mock.ts), never Leopards.
    COURIER_PROVIDER: 'mock',
    CLOUDINARY_URL: `cloudinary://parity-key:parity-secret@${MOCK_CLOUD}?upload_prefix=${encodeURIComponent(CLOUDINARY_URL)}`,
    CLOUDINARY_CLOUD_NAME: '',
    CLOUDINARY_API_KEY: '',
    CLOUDINARY_API_SECRET: '',
    CLOUDINARY_FOLDER: 'bdh/parity',
    // The shop's clock at 08:00 (today's date kept), so the delivery times on offer, and the golden
    // master's "today-11:00-AM" order, don't depend on when the tests run. Never set in production.
    STORE_CLOCK_TIME: '08:00',
    // The product workbook's picture thumbnails come from the mock too (res.cloudinary.com otherwise).
    CLOUDINARY_DELIVERY_ORIGIN: CLOUDINARY_URL,
    // No Meta Pixel or Conversions API, whatever .env.local holds: test orders never reach the shop's ads.
    NEXT_PUBLIC_META_PIXEL_ID: '',
    META_CAPI_TOKEN: '',
  };
}

export function buildNext(): void {
  mkdirSync(LOG_DIR, { recursive: true });
  console.log('Building Next.js (production build)...');
  run(NEXT_BIN, ['build'], { cwd: REPO_ROOT, env: nextEnv() });
}

export function nextBuildExists(): boolean {
  return existsSync(path.join(REPO_ROOT, '.next', 'BUILD_ID'));
}

// Servers run in their own process group (so stopping one also stops whatever it started), which
// would outlive the harness: whatever is still running when the harness exits is stopped with it.
const running = new Set<ChildProcess>();
process.on('exit', () => {
  for (const child of running) {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, 'SIGTERM');
    } catch {
      // already gone
    }
  }
});

function spawnLogged(name: string, command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): ManagedProcess {
  mkdirSync(LOG_DIR, { recursive: true });
  const logFile = path.join(LOG_DIR, `${name}.log`);
  const log = createWriteStream(logFile, { flags: 'w' });
  const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  running.add(child);
  child.once('exit', () => running.delete(child));
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  return { name, child, logFile };
}

/** Whether something already accepts connections on the port (a leftover server, another app). */
function portInUse(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ port, host });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function waitForHttp(proc: ManagedProcess, url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) {
      throw new Error(`${proc.name} exited with ${proc.child.exitCode} before becoming ready; see ${proc.logFile}`);
    }
    try {
      const res = await fetch(url);
      // Only ours: a server that was already listening must not pass for it.
      if (res.ok && proc.child.exitCode === null) return;
    } catch {
      // not listening yet
    }
    await sleep(500);
  }
  throw new Error(`${proc.name} did not answer ${url} within ${timeoutMs / 1000}s; see ${proc.logFile}`);
}

export async function startNext(env: NodeJS.ProcessEnv = nextEnv()): Promise<ManagedProcess> {
  if (await portInUse(NEXT_PORT, new URL(NEXT_URL).hostname)) {
    throw new Error(`Port ${NEXT_PORT} is already in use; stop what listens there (a leftover \`next start\`?) and retry.`);
  }
  const proc = spawnLogged('next', NEXT_BIN, ['start', '-p', String(NEXT_PORT), '-H', NEXT_HOST], REPO_ROOT, env);
  await waitForHttp(proc, `${NEXT_URL}/favicon.ico`, 120_000);
  return proc;
}

export async function stopProcess(proc: ManagedProcess): Promise<void> {
  const { child } = proc;
  if (child.exitCode !== null || child.pid === undefined) return;
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    return;
  }
  const timedOut = await Promise.race([exited.then(() => false), sleep(10_000).then(() => true)]);
  if (timedOut) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
}
