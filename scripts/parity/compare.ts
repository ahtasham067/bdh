// Compares a recorded run with the golden master (the Rails app's recordings, scripts/parity/golden),
// scenario by scenario, after normalizing run-specific values.
//   node scripts/parity/compare.ts [label] [--suites a,b]        label defaults to "candidate"
// Seeded image URLs are matched to the Rails blob they replace through fixtures/image-map.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { GOLDEN_DIR, RECORDINGS_DIR, REPORTS_DIR, SEED_CUTOFF } from './config.ts';
import { classify, type Outcome, type ScenarioResult } from './lib/compare.ts';
import { readFixtureMeta } from './lib/db.ts';
import { readImageMap } from './lib/db-views.ts';
import { normalizeRecording, type NormalizeOptions } from './lib/normalize.ts';
import type { Recording } from './lib/types.ts';
import { SUITES } from './scenarios/index.ts';

function parseArgs(argv: string[]) {
  const positional: string[] = [];
  let suites: string[] | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--suites') suites = argv[++i].split(',');
    else positional.push(argv[i]);
  }
  if (positional.length > 1) throw new Error('Usage: compare.ts [label] [--suites a,b]');
  return { label: positional[0] ?? 'candidate', suites };
}

function load(dir: string, suite: string, scenario: string): Recording | undefined {
  const file = path.join(dir, suite, `${scenario}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Recording) : undefined;
}

function preview(value: unknown): string {
  const text = JSON.stringify(value);
  return text === undefined ? 'undefined' : text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

const args = parseArgs(process.argv.slice(2));
const runDir = path.join(RECORDINGS_DIR, args.label);
if (!existsSync(runDir)) throw new Error(`No recordings labelled ${args.label} in ${RECORDINGS_DIR}; run record.ts first`);

const options: NormalizeOptions = {
  seedCutoff: SEED_CUTOFF,
  maxSeedBlobId: readFixtureMeta().maxBlobId,
  imageUrlToBlob: new Map(Object.entries(readImageMap())),
};

const results: ScenarioResult[] = [];
for (const suite of SUITES.filter((item) => !args.suites || args.suites.includes(item.id))) {
  for (const scenario of suite.scenarios) {
    const golden = load(GOLDEN_DIR, suite.id, scenario.id);
    const run = load(runDir, suite.id, scenario.id);
    results.push(
      classify(
        suite.id,
        scenario.id,
        golden && normalizeRecording(golden, options),
        run && normalizeRecording(run, options),
        scenario,
      ),
    );
  }
}

const counts: Record<Outcome, number> = { match: 0, expected: 0, diff: 0, missing: 0, skipped: 0 };
for (const result of results) counts[result.outcome] += 1;

const lines: string[] = [`# Parity: golden master vs ${args.label}`, '', `| outcome | scenarios |`, `|---|---|`];
for (const [outcome, count] of Object.entries(counts)) lines.push(`| ${outcome} | ${count} |`);
for (const outcome of ['diff', 'missing', 'expected', 'skipped'] as const) {
  const items = results.filter((result) => result.outcome === outcome);
  if (items.length === 0) continue;
  lines.push('', `## ${outcome}`);
  for (const item of items) {
    lines.push('', `### ${item.suite} / ${item.scenario}${item.reason ? ` — ${item.reason}` : ''}`);
    for (const difference of item.differences.slice(0, 12)) {
      lines.push(`- \`${difference.path}\` ${difference.kind}: ${preview(difference.baseline)} → ${preview(difference.candidate)}`);
    }
    if (item.differences.length > 12) lines.push(`- … ${item.differences.length - 12} more`);
  }
}

mkdirSync(REPORTS_DIR, { recursive: true });
const reportBase = path.join(REPORTS_DIR, `golden--${args.label}`);
writeFileSync(`${reportBase}.md`, `${lines.join('\n')}\n`);
writeFileSync(`${reportBase}.json`, `${JSON.stringify({ counts, results }, null, 2)}\n`);

console.log(Object.entries(counts).map(([outcome, count]) => `${outcome}: ${count}`).join('  '));
for (const result of results.filter((item) => item.outcome === 'diff' || item.outcome === 'missing')) {
  const first = result.differences[0];
  console.log(`  ${result.outcome.toUpperCase()} ${result.suite}/${result.scenario}${first ? `  ${first.path} ${preview(first.baseline)} → ${preview(first.candidate)}` : `  ${result.reason}`}`);
}
console.log(`Report: ${reportBase}.md`);
process.exit(counts.diff + counts.missing > 0 ? 1 : 0);
