// Prints the unit tests' coverage (coverage/coverage-summary.json, from `jest --coverage
// --coverageReporters=json-summary`) as a Markdown table, for the CI job's summary page.
import { existsSync, readFileSync } from 'node:fs';

const file = 'coverage/coverage-summary.json';
if (!existsSync(file)) {
  console.log('No coverage summary was written (the unit tests did not finish).');
  process.exit(0);
}

type Metric = { total: number; covered: number; pct: number };
const total = (JSON.parse(readFileSync(file, 'utf8')) as { total: Record<string, Metric> }).total;
const rows = ['lines', 'statements', 'functions', 'branches'].map((name) => {
  const metric = total[name];
  return `| ${name} | ${metric.pct.toFixed(1)}% | ${metric.covered} / ${metric.total} |`;
});
console.log(['### Unit test coverage', '', '| Metric | Covered | Count |', '| --- | --- | --- |', ...rows, ''].join('\n'));
