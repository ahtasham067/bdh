import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parseServeOptions } from './serve-options.ts';

test('by default the stack builds Next and starts from the seed data', () => {
  assert.deepEqual(parseServeOptions([]), { build: true, keepData: false });
  assert.deepEqual(parseServeOptions(['--no-build']), { build: false, keepData: false });
});

test('--keep-data leaves the local database as it is', () => {
  assert.deepEqual(parseServeOptions(['--keep-data']), { build: true, keepData: true });
  assert.deepEqual(parseServeOptions(['--no-build', '--keep-data']), { build: false, keepData: true });
});

test('an argument it does not know is refused, so a misspelt --keep-data never resets the database', () => {
  assert.throws(() => parseServeOptions(['--keep-date']), /Unknown argument --keep-date/);
});

test('serve.ts reads its options before it touches the database, and resets only without --keep-data', () => {
  const source = readFileSync(path.join(import.meta.dirname, '..', 'serve.ts'), 'utf8');
  const options = source.indexOf('parseServeOptions(process.argv.slice(2))');
  const reset = source.indexOf('if (options.keepData) await linkSeededAccounts();\nelse await resetData();');
  assert.ok(options > 0 && reset > options);
  // The only other reset is the control server's POST /reset, which a test asks for.
  assert.equal(source.split('await resetData()').length - 1, 2);
});
