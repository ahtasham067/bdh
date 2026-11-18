// The browser's JavaScript after `next build` (.next/static), gzipped as it is served: a Markdown report
// for the CI job's summary, and a GitHub warning (never a failure) when the total or one file grows past
// its budget. Budgets: BUNDLE_BUDGET_KB (all files, default 1100) and BUNDLE_FILE_BUDGET_KB (one file,
// default 250), both in gzipped kB.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = '.next/static';
if (!existsSync(root)) {
  console.log('No production build found (.next/static): run `npm run build` first.');
  process.exit(0);
}

const budget = Number(process.env.BUNDLE_BUDGET_KB ?? 1100);
const fileBudget = Number(process.env.BUNDLE_FILE_BUDGET_KB ?? 250);

function* walk(directory: string): Generator<string> {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (path.endsWith('.js')) yield path;
  }
}

const files = [...walk(root)].map((path) => {
  const raw = readFileSync(path);
  return { path: relative('.next', path), raw: raw.length / 1024, gzip: gzipSync(raw, { level: 9 }).length / 1024 };
});
const totalGzip = files.reduce((sum, file) => sum + file.gzip, 0);
const totalRaw = files.reduce((sum, file) => sum + file.raw, 0);
const largest = [...files].sort((a, b) => b.gzip - a.gzip).slice(0, 10);
const kb = (value: number) => `${value.toFixed(1)} kB`;

console.log(
  [
    '### Browser JavaScript (gzipped)',
    '',
    `${files.length} files, ${kb(totalGzip)} gzipped (${kb(totalRaw)} raw); budget ${budget} kB, ${fileBudget} kB per file.`,
    '',
    '| File | Gzipped | Raw |',
    '| --- | --- | --- |',
    ...largest.map((file) => `| \`${file.path}\` | ${kb(file.gzip)} | ${kb(file.raw)} |`),
    '',
  ].join('\n'),
);

// Annotations go to stderr so the summary above stays clean; GitHub reads both.
if (totalGzip > budget) console.error(`::warning::The browser JavaScript is ${kb(totalGzip)} gzipped, over the ${budget} kB budget.`);
for (const file of files.filter((entry) => entry.gzip > fileBudget)) {
  console.error(`::warning file=.next/${file.path}::${file.path} is ${kb(file.gzip)} gzipped, over the ${fileBudget} kB per-file budget.`);
}
