// CI check (docs/CI.md, "Environment and legacy check"): run with
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/check-env.ts
//
// 1. Every environment variable the app reads (process.env.NAME, process.env['NAME'] or the server's
//    env('NAME') helpers) is documented in .env.example, as `NAME=` or as a commented `# NAME=`; and
//    every variable .env.example documents is still read somewhere (no stale entries).
//    Platform, build and test-harness variables are listed in PLATFORM below instead.
// 2. No tracked file mentions the shop this code base was never meant to carry over from: its name,
//    domains or keys (the word is built at run time, so this file doesn't match itself).
//
// Exits 1 with GitHub annotations (::error file=…) when either check fails.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Set by the platform, the build or the test harness; never configured by hand in .env.local. */
const PLATFORM = new Set([
  'NODE_ENV',
  'NEXT_RUNTIME',
  'NEXT_PUBLIC_APP_BUILD', // next.config.mjs sets it from the commit
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
  'VERCEL_BRANCH_URL', // a Preview's branch address (lib/server/backend/controllers/payments.ts)
  'VERCEL_GIT_COMMIT_SHA',
  'VERCEL_PROJECT_PRODUCTION_URL',
  'GITHUB_SHA',
  'CI',
  'ADMIN_PASSWORD', // npm run admin:create reads it for one run (CLAUDE.md)
  'CLOUDINARY_DELIVERY_ORIGIN', // the test stack's Cloudinary mock
  'STORE_CLOCK_TIME', // the test stack's fixed clock
  'EXPO_BASE_URL', // expo-server-sdk's own address: lib/server/push.ts sets it from PUSH_API_BASE (test stack)
  'BUNDLE_BUDGET_KB', // scripts/ci/bundle-size.ts, CI only
  'BUNDLE_FILE_BUDGET_KB',
  // The pipeline's own scripts (scripts/ci/*.ts), set by deploy.yml, rollback.yml and ci.yml from
  // GitHub variables and run data (docs/CICD.md); never the app's settings.
  'SITE_URL',
  'DEPLOY_URL',
  'NEEDS',
  'WORKFLOW',
  'ROLLBACK_REASON',
  'PR_LABELS',
  'GITHUB_ACTOR',
  'GITHUB_REPOSITORY',
  'GITHUB_RUN_ID',
  'GITHUB_SERVER_URL',
  'GITHUB_STEP_SUMMARY',
  'GITHUB_OUTPUT', // scripts/ci/e2e-gate.ts: the deploy gate's answer
  'GITHUB_API_URL',
  'GH_TOKEN',
]);

/** Prefixes of the end-to-end and parity harness's own variables. */
const HARNESS_PREFIXES = ['E2E_', 'PARITY_'];

/** Where the app's code lives (tests are left out: they set variables, they don't configure the app). */
const SOURCE = /^(app|lib|components|hooks|scripts|instrumentation\.ts|next\.config\.mjs|proxy\.ts|middleware\.ts|playwright\.config\.ts)/;
const TEST_FILE = /(__tests__\/|\.test\.tsx?$|\.spec\.tsx?$)/;
const CODE_FILE = /\.(ts|tsx|mjs|js)$/;

// process.env.NAME, process.env['NAME'], env('NAME') (lib/server/supabase.ts, whatsapp.ts) and
// env.NAME (helpers that take process.env as a parameter, like lib/server/rate-limit.ts).
const READS = [
  /process\.env\.([A-Z][A-Z0-9_]*)/g,
  /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
  /\benv\(\s*['"]([A-Z][A-Z0-9_]*)['"]/g,
  /\benv\.([A-Z][A-Z0-9_]*)/g,
];

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const problems: string[] = [];
const fail = (message: string, file?: string, line?: number) => {
  problems.push(message);
  const where = file ? ` file=${file}${line ? `,line=${line}` : ''}` : '';
  console.log(`::error${where}::${message}`);
};

// --- 1. Variables read in code vs documented in .env.example -------------------------------------
const read = new Map<string, string>(); // name -> first file that reads it
for (const file of tracked) {
  if (!SOURCE.test(file) || TEST_FILE.test(file) || !CODE_FILE.test(file) || file === 'scripts/ci/check-env.ts') continue;
  const text = readFileSync(file, 'utf8');
  for (const pattern of READS) {
    for (const match of text.matchAll(pattern)) if (!read.has(match[1])) read.set(match[1], file);
  }
}

const documented = new Set<string>();
for (const line of readFileSync('.env.example', 'utf8').split('\n')) {
  const match = /^\s*#?\s*([A-Z][A-Z0-9_]*)=/.exec(line);
  if (match) documented.add(match[1]);
}

const exempt = (name: string) => PLATFORM.has(name) || HARNESS_PREFIXES.some((prefix) => name.startsWith(prefix));
const missing = [...read.keys()].filter((name) => !documented.has(name) && !exempt(name)).sort();
const stale = [...documented].filter((name) => !read.has(name)).sort();
for (const name of missing) fail(`${name} is read by the app but not documented in .env.example`, read.get(name));
for (const name of stale) fail(`${name} is documented in .env.example but nothing reads it`, '.env.example');

// --- 2. Legacy references --------------------------------------------------------------------------
const legacy = new RegExp(['na', 'eem'].join(''), 'i');
for (const file of tracked) {
  if (file === 'package-lock.json' || /\.(png|jpe?g|webp|gif|ico|woff2?|xlsx|pdf)$/.test(file)) continue;
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // a submodule or a file removed in the working tree
  }
  if (legacy.test(file)) fail('a file name refers to the old shop', file);
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (legacy.test(line)) fail('a reference to the old shop (name, URL or key)', file, index + 1);
  });
}

console.log(`Environment: ${read.size} variables read, ${documented.size} documented in .env.example.`);
if (problems.length > 0) {
  console.log(`${problems.length} problem${problems.length === 1 ? '' : 's'} found.`);
  process.exit(1);
}
console.log('No undocumented or stale variables, and no references to the old shop.');
