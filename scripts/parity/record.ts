// Replays every scenario against the app on the local Supabase stack (`supabase start`) and stores
// the responses, for compare.ts to check against the Rails golden master.
//   node scripts/parity/record.ts [--label name] [--suites orders,auth-admin] [--no-build] [--no-servers]
// Builds Next first unless --no-build; --no-servers expects Next and the mocks already listening on
// the configured ports. Each suite starts from the seed data, so this resets the local database.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { CLOUDINARY_PORT, NEXT_URL, RECORDINGS_DIR, RESEND_PORT } from './config.ts';
import { writeAssets } from './lib/assets.ts';
import { clearTestCities, queryJson, resetData, setTestCities, type TestCity } from './lib/db.ts';
import { viewSql } from './lib/db-views.ts';
import { send, type RequestContext } from './lib/http.ts';
import { startMockCloudinary, type MockCloudinary } from './lib/mock-cloudinary.ts';
import { startMockResend, type MockResend } from './lib/mock-resend.ts';
import { redactEmailHtml, redactJson } from './lib/redact.ts';
import { buildNext, nextBuildExists, startNext, stopProcess, type ManagedProcess } from './lib/stack.ts';
import { getPath, interpolate } from './lib/template.ts';
import type { RecordedEmail, Recording, RequestSpec, Role, Scenario, Suite } from './lib/types.ts';
import { CREDENTIALS } from './scenarios/fixtures.ts';
import { SUITES } from './scenarios/index.ts';

interface Options {
  label: string;
  suites?: string[];
  build: boolean;
  startServers: boolean;
}

function parseArgs(argv: string[]): Options {
  const options: Options = { label: 'candidate', build: true, startServers: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--label') options.label = argv[++i];
    else if (arg === '--suites') options.suites = argv[++i].split(',');
    else if (arg === '--no-build') options.build = false;
    else if (arg === '--no-servers') options.startServers = false;
    else throw new Error(`Unknown argument ${arg}`);
  }
  return options;
}

async function login(url: string, body: string, attempts = 2): Promise<Response> {
  try {
    return await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  } catch (error) {
    // A pooled keep-alive socket the server already closed; logging in again is harmless.
    if (attempts <= 1) throw error;
    await sleep(200);
    return login(url, body, attempts - 1);
  }
}

async function loginRoles(): Promise<Partial<Record<Role, string>>> {
  const tokens: Partial<Record<Role, string>> = {};
  for (const [role, credentials] of Object.entries(CREDENTIALS)) {
    const customer = credentials.kind === 'customer';
    const res = await login(
      `${NEXT_URL}${customer ? '/api/auth/user-login' : '/api/admin/login'}`,
      JSON.stringify(
        customer ? { emailOrPhone: credentials.login, password: credentials.password } : { username: credentials.login, password: credentials.password },
      ),
    );
    const data = (await res.json()) as { token?: string };
    if (!res.ok || !data.token) throw new Error(`Could not log in ${role}: ${res.status} ${JSON.stringify(data)}`);
    tokens[role as Role] = data.token;
  }
  return tokens;
}

function captureVars(scenario: Scenario, body: unknown, text: string, emails: RecordedEmail[], vars: Record<string, string>) {
  for (const [name, source] of Object.entries(scenario.capture ?? {})) {
    let value: unknown;
    if (source === 'text') value = text;
    else if (source.startsWith('json:')) value = getPath(body, source.slice('json:'.length));
    else if (source === 'email:reset-token') {
      value = emails.map((email) => email.html?.match(/reset-password\?token=([^"&<\s]+)/)?.[1]).find(Boolean);
    } else throw new Error(`Unknown capture source ${source}`);
    if (value === undefined || value === null) throw new Error(`Capture ${name} (${source}) found nothing`);
    vars[name] = String(value);
  }
}

interface Mocks {
  resend: MockResend;
  cloudinary: MockCloudinary;
}

/** Direct Rails calls (the SSR product page, related products) replay against the Next route that replaced them. */
function replayRequest(scenario: Scenario): RequestSpec {
  const request = scenario.request;
  if ((request.target ?? 'next') !== 'rails') return request;
  // Keep the Accept header the direct callers sent: it decides error bodies.
  return { ...request, target: 'next', path: scenario.candidate?.path ?? request.path, headers: { accept: 'application/json', ...request.headers } };
}

async function recordScenario(suite: Suite, scenario: Scenario, ctx: RequestContext, mocks: Mocks): Promise<Recording> {
  const recording: Recording = {
    suite: suite.id,
    scenario: scenario.id,
    title: scenario.title,
    covers: scenario.covers,
    request: {
      method: scenario.request.method,
      path: scenario.request.path,
      target: scenario.request.target ?? 'next',
      as: scenario.request.as ?? 'anon',
    },
    response: { status: 0, headers: {}, bodyType: 'empty', body: null },
  };
  try {
    const request = interpolate(replayRequest(scenario), ctx.vars);
    recording.request.path = request.path;
    const emailsBefore = mocks.resend.emails.length;
    const imageCallsBefore = mocks.cloudinary.calls.length;
    const { response, text } = await send(request, ctx);
    const emails = mocks.resend.emails.slice(emailsBefore);
    if (request.method !== 'GET') {
      // Replaced and deleted images are removed after the response.
      await sleep(150);
      const calls = mocks.cloudinary.calls.slice(imageCallsBefore);
      if (calls.length > 0) recording.cloudinary = calls;
    }
    recording.response = { ...response, body: redactJson(response.body) };
    if (scenario.emails) recording.emails = emails.map((email) => ({ ...email, html: email.html && redactEmailHtml(email.html) }));
    if (scenario.db) recording.db = Object.fromEntries(scenario.db.map((view) => [view, queryJson(viewSql(view))]));
    captureVars(scenario, response.body, text, emails, ctx.vars);
  } catch (error) {
    recording.error = error instanceof Error ? error.message : String(error);
  }
  return recording;
}

/**
 * The cities the scenarios deliver to (Sahiwal and Lahore), as the test stack's courier list: the seed
 * holds no cities (they come only from the courier), so each suite inserts them after its reset, and the
 * run removes them when it ends.
 */
const PARITY_CITIES: TestCity[] = [
  { id: '1', name: 'Sahiwal' },
  { id: '2', name: 'Lahore' },
];

async function recordSuite(suite: Suite, mocks: Mocks, outDir: string) {
  await resetData();
  setTestCities(PARITY_CITIES);
  // The synchronous reset blocks the event loop; let fetch notice sockets the servers closed meanwhile.
  await sleep(300);
  const ctx: RequestContext = { tokens: await loginRoles(), vars: {} };
  mocks.resend.clear();
  const suiteDir = path.join(outDir, suite.id);
  rmSync(suiteDir, { recursive: true, force: true });
  mkdirSync(suiteDir, { recursive: true });
  const summary = [];
  for (const scenario of suite.scenarios) {
    if (scenario.candidate?.skip) continue;
    const recording = await recordScenario(suite, scenario, ctx, mocks);
    writeFileSync(path.join(suiteDir, `${scenario.id}.json`), `${JSON.stringify(recording, null, 2)}\n`);
    summary.push({ id: scenario.id, status: recording.response.status, bodyType: recording.response.bodyType, error: recording.error });
  }
  const errors = summary.filter((item) => item.error);
  console.log(`${suite.id}: ${summary.length} scenarios recorded${errors.length ? `, ${errors.length} harness errors` : ''}`);
  for (const item of errors) console.log(`  ! ${item.id}: ${item.error}`);
  return { id: suite.id, scenarios: summary };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const suites = options.suites ? SUITES.filter((suite) => options.suites?.includes(suite.id)) : SUITES;
  if (suites.length === 0) throw new Error(`No suites match ${options.suites?.join(',')}`);
  writeAssets();

  // Re-recording some suites keeps the label's other suites.
  const outDir = path.join(RECORDINGS_DIR, options.label);
  if (!options.suites) rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const processes: ManagedProcess[] = [];
  const mocks: Mocks = { resend: await startMockResend(RESEND_PORT), cloudinary: await startMockCloudinary(CLOUDINARY_PORT) };
  const shutdown = async () => {
    for (const proc of processes.reverse()) await stopProcess(proc);
    try {
      clearTestCities();
    } catch {
      // The database is gone already: nothing to remove.
    }
    await mocks.resend.close();
    await mocks.cloudinary.close();
  };
  process.once('SIGINT', () => void shutdown().then(() => process.exit(130)));

  try {
    if (options.startServers) {
      if (options.build || !nextBuildExists()) buildNext();
      processes.push(await startNext());
    }
    const indexFile = path.join(outDir, 'index.json');
    const previous = existsSync(indexFile) ? (JSON.parse(readFileSync(indexFile, 'utf8')) as { suites: Array<{ id: string }> }).suites : [];
    const results: Array<Awaited<ReturnType<typeof recordSuite>>> = [];
    for (const suite of suites) results.push(await recordSuite(suite, mocks, outDir));
    const merged = [...previous.filter((item) => !results.some((result) => result.id === item.id)), ...results];
    writeFileSync(indexFile, `${JSON.stringify({ label: options.label, recordedAt: new Date().toISOString(), suites: merged }, null, 2)}\n`);
    console.log(`\nRecordings written to ${outDir}`);
  } finally {
    await shutdown();
  }
}

await main();
