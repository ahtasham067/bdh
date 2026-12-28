// CI check (docs/CI.md, "Dependency review"), run on pull requests into main when GitHub's own dependency
// review can't run: a private repository without GitHub Code Security, or the dependency graph off
// (.github/workflows/dependency-review.yml).
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/check-dependencies.ts --base origin/main
//
// Like actions/dependency-review-action, it looks only at what the pull request brings in: a package in
// package-lock.json at a version the base branch's lockfile doesn't have (added, or upgraded). It fails on:
//   1. a High or Critical advisory on one of them (npm audit's advisories, read from the lockfile alone:
//      nothing is installed and no install script runs);
//   2. a license the shop can't use: GPL or AGPL, which would oblige it to publish its own code. The
//      license comes from the lockfile, else from the npm registry; an SPDX expression passes when one of
//      its OR choices avoids them.
// Exits 1 with GitHub annotations. A license it can't read is a warning, as with GitHub's review.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The same list as the GitHub review's `deny-licenses`. */
export const DENIED_LICENSES = [
  'AGPL-1.0-only',
  'AGPL-1.0-or-later',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  'GPL-2.0-only',
  'GPL-2.0-or-later',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
];
export const FAILING_SEVERITIES = ['high', 'critical'];
const REGISTRY = 'https://registry.npmjs.org';

export interface LockPackage {
  name: string;
  version: string;
  /** As the lockfile records it; often absent. */
  license?: string;
}

interface LockEntry {
  version?: string;
  /** The real name of an aliased package (its path holds the alias). */
  name?: string;
  license?: unknown;
  link?: boolean;
}

export interface Lockfile {
  packages?: Record<string, LockEntry>;
}

const PREFIX = 'node_modules/';

/** A license field as text: "MIT", { type: "MIT" }, or an old `licenses` list (read as a choice). */
export function licenseText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (Array.isArray(value)) {
    const types = value.map(licenseText).filter((type): type is string => Boolean(type));
    return types.length > 0 ? types.map((type) => `(${type})`).join(' OR ') : undefined;
  }
  if (value && typeof value === 'object' && 'type' in value) return licenseText((value as { type: unknown }).type);
  return undefined;
}

/** The installed packages of a package-lock.json (v2 or v3), by path, each with its name and version. */
export function lockEntries(lock: Lockfile | null): Map<string, LockPackage> {
  const found = new Map<string, LockPackage>();
  for (const [path, entry] of Object.entries(lock?.packages ?? {})) {
    const at = path.lastIndexOf(PREFIX);
    // The project itself, workspace folders and links aren't packages from the registry.
    if (at < 0 || entry.link || !entry.version) continue;
    found.set(path, { name: entry.name ?? path.slice(at + PREFIX.length), version: entry.version, license: licenseText(entry.license) });
  }
  return found;
}

export const packageKey = (pkg: { name: string; version: string }) => `${pkg.name}@${pkg.version}`;

/** What the pull request brings in: each package at a version the base lockfile doesn't have, once. */
export function addedPackages(base: Map<string, LockPackage>, head: Map<string, LockPackage>): LockPackage[] {
  const before = new Set([...base.values()].map(packageKey));
  const added = new Map<string, LockPackage>();
  for (const pkg of head.values()) {
    const key = packageKey(pkg);
    if (!before.has(key) && !added.has(key)) added.set(key, pkg);
  }
  return [...added.values()];
}

/** An SPDX identifier as the deny list spells it: the deprecated "GPL-3.0" and "GPL-2.0+" included. */
function normalizeLicense(id: string): string {
  const old = /^(A?GPL-\d\.\d)(\+)?$/i.exec(id);
  if (old) return `${old[1].toUpperCase()}-${old[2] ? 'or-later' : 'only'}`;
  return id;
}

/**
 * Whether an SPDX expression leaves only licenses from `denied`: OR is a choice (one allowed choice is
 * enough), AND needs every part allowed, parentheses group, and an exception (WITH) doesn't lift a denial.
 */
export function isDeniedLicense(expression: string, denied: string[] = DENIED_LICENSES): boolean {
  const deny = new Set(denied.map((id) => id.toLowerCase()));
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const peek = () => tokens[at]?.toUpperCase();
  // Each returns whether the shop may use that part.
  const term = (): boolean => {
    if (tokens[at] === '(') {
      at += 1;
      const allowed = choice();
      if (tokens[at] === ')') at += 1;
      return allowed;
    }
    const id = tokens[at] ?? '';
    at += 1;
    if (peek() === 'WITH') at += 2;
    return !deny.has(normalizeLicense(id).toLowerCase());
  };
  const all = (): boolean => {
    let allowed = term();
    while (peek() === 'AND') {
      at += 1;
      allowed = term() && allowed;
    }
    return allowed;
  };
  const choice = (): boolean => {
    let allowed = all();
    while (peek() === 'OR') {
      at += 1;
      allowed = all() || allowed;
    }
    return allowed;
  };
  return tokens.length > 0 && !choice();
}

interface AuditAdvisory {
  title?: string;
  url?: string;
  severity?: string;
}

/** `npm audit --json` (report version 2): each vulnerable package, where it is installed, and why. */
export interface AuditReport {
  vulnerabilities?: Record<string, { name?: string; nodes?: string[]; via?: (string | AuditAdvisory)[] }>;
  error?: { summary?: string };
}

export interface Advisory {
  package: string;
  severity: string;
  title: string;
  url: string;
}

/**
 * The High and Critical advisories on the packages the pull request brings in. Only a package's own
 * advisories count (a name in `via` is a dependency's, reported on that dependency).
 */
export function newAdvisories(report: AuditReport, head: Map<string, LockPackage>, added: LockPackage[]): Advisory[] {
  const brought = new Set(added.map(packageKey));
  const found = new Map<string, Advisory>();
  for (const vulnerability of Object.values(report.vulnerabilities ?? {})) {
    for (const path of vulnerability.nodes ?? []) {
      const pkg = head.get(path);
      if (!pkg || !brought.has(packageKey(pkg))) continue;
      for (const via of vulnerability.via ?? []) {
        if (typeof via === 'string' || !FAILING_SEVERITIES.includes(via.severity ?? '')) continue;
        const advisory = { package: packageKey(pkg), severity: via.severity!, title: via.title ?? 'advisory', url: via.url ?? '' };
        found.set(`${advisory.package} ${advisory.url || advisory.title}`, advisory);
      }
    }
  }
  return [...found.values()];
}

/** The license the npm registry gives for that version, or undefined when it can't be read. */
async function registryLicense(pkg: LockPackage): Promise<string | undefined> {
  try {
    const response = await fetch(`${REGISTRY}/${pkg.name.replace('/', '%2F')}/${encodeURIComponent(pkg.version)}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return undefined;
    const manifest = (await response.json()) as { license?: unknown; licenses?: unknown };
    return licenseText(manifest.license) ?? licenseText(manifest.licenses);
  } catch {
    return undefined;
  }
}

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** npm audit's report from the lockfile alone; npm exits 1 when it finds anything, so its output is read anyway. */
function audit(): AuditReport {
  let output: string;
  try {
    output = execFileSync('npm', ['audit', '--json', '--package-lock-only'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (failure) {
    output = String((failure as { stdout?: unknown }).stdout ?? '');
  }
  try {
    return JSON.parse(output) as AuditReport;
  } catch {
    return { error: { summary: 'npm audit gave no report' } };
  }
}

const escapeData = (text: string) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

async function main(): Promise<void> {
  const flag = process.argv.indexOf('--base');
  const base = flag > 0 ? process.argv[flag + 1] : 'origin/main';
  const mergeBase = git('merge-base', base, 'HEAD').trim();
  let baseLock: Lockfile | null = null;
  try {
    baseLock = JSON.parse(git('show', `${mergeBase}:package-lock.json`)) as Lockfile;
  } catch {
    console.log(`No package-lock.json on ${base}: every package counts as new.`);
  }
  const head = lockEntries(JSON.parse(readFileSync('package-lock.json', 'utf8')) as Lockfile);
  const added = addedPackages(lockEntries(baseLock), head);
  console.log(`Dependencies compared with ${base}: ${added.length} package version(s) added or changed.`);
  if (added.length === 0) {
    console.log('Dependency review: OK.');
    return;
  }

  let errors = 0;
  const report = audit();
  if (report.error) {
    console.log(`::error title=Dependency review::${escapeData(`npm audit failed: ${report.error.summary ?? 'no report'}`)}`);
    errors += 1;
  }
  for (const advisory of newAdvisories(report, head, added)) {
    console.log(
      `::error file=package-lock.json,title=Dependency review::${escapeData(`${advisory.package}: ${advisory.severity} vulnerability, ${advisory.title} ${advisory.url}`.trim())}`,
    );
    errors += 1;
  }

  const unknown: string[] = [];
  const queue = [...added];
  const worker = async () => {
    for (let pkg = queue.shift(); pkg; pkg = queue.shift()) {
      const license = pkg.license ?? (await registryLicense(pkg));
      if (!license) unknown.push(packageKey(pkg));
      else if (isDeniedLicense(license)) {
        console.log(
          `::error file=package-lock.json,title=Dependency review::${escapeData(`${packageKey(pkg)} is licensed ${license}, which the shop can't use (it would oblige the shop to publish its own code).`)}`,
        );
        errors += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  if (unknown.length > 0)
    console.log(`::warning title=Dependency review::${escapeData(`No license found for ${unknown.sort().join(', ')}: check it by hand.`)}`);

  if (errors > 0) {
    console.log(`::error::${errors} dependency problem(s). Choose another version or package (docs/CI.md, "Dependency review").`);
    process.exit(1);
  }
  console.log('Dependency review: OK.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
