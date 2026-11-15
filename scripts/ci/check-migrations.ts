// CI check (docs/CICD.md, "Migration safety"), run on every pull request into main:
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/check-migrations.ts --base origin/main
//
// The database changes before the new app goes live (deploy.yml: migrate, then deploy), so every
// migration must work with the app that is live now: add first, remove or rename in a later release.
// This check compares the pull request with its base branch and refuses:
//   1. a migration already on the base branch (so already applied) that was edited, deleted or renamed;
//   2. a new migration whose name isn't `<14-digit timestamp>_<name>.sql`, whose timestamp is already
//      taken, or that sorts before the newest migration on the base branch (`supabase db push` refuses
//      to insert one before the last applied migration);
//   3. destructive statements in a new migration: DROP TABLE, DROP COLUMN, TRUNCATE, DELETE without
//      WHERE, and renaming a table or a column (the live app still uses the old name).
// A pull request labelled `allow-destructive-migration` passes with warnings instead: the label is the
// explicit approval. Comments and quoted strings are ignored. Exits 1 with GitHub annotations.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const MIGRATIONS_DIR = 'supabase/migrations';
export const OVERRIDE_LABEL = 'allow-destructive-migration';
const FILENAME = /^(\d{14})_[A-Za-z0-9_]+\.sql$/;

export interface Finding {
  file: string;
  line: number;
  message: string;
}

/** A change to the migrations folder, as `git diff --name-status` reports it. */
export interface Change {
  status: string;
  path: string;
  /** The old path of a rename or copy. */
  from?: string;
}

/**
 * SQL with comments and quoted strings blanked out, and quoted identifiers reduced to plain names
 * (same length, newlines kept, so offsets and line numbers still match the file). Dollar-quoted
 * bodies (functions) stay: their statements are checked too.
 */
export function blankNonCode(sql: string): string {
  const out = sql.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (out[i] !== '\n') out[i] = ' ';
  };
  let i = 0;
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    if (two === '--') {
      const end = sql.indexOf('\n', i);
      const stop = end === -1 ? sql.length : end;
      blank(i, stop);
      i = stop;
    } else if (two === '/*') {
      // Block comments nest in Postgres.
      let depth = 1;
      let j = i + 2;
      while (j < sql.length && depth > 0) {
        if (sql.slice(j, j + 2) === '/*') {
          depth++;
          j += 2;
        } else if (sql.slice(j, j + 2) === '*/') {
          depth--;
          j += 2;
        } else j++;
      }
      blank(i, j);
      i = j;
    } else if (sql[i] === "'" || sql[i] === '"') {
      const quote = sql[i];
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === quote && sql[j + 1] === quote) j += 2;
        else if (sql[j] === quote) break;
        else j++;
      }
      const end = Math.min(j, sql.length);
      // A string's text is blanked; a quoted identifier stays a name ("Orders" → "xxxxxx").
      if (quote === "'") blank(i, Math.min(end + 1, sql.length));
      else for (let k = i + 1; k < end; k++) if (out[k] !== '\n') out[k] = 'x';
      i = end + 1;
    } else i++;
  }
  return out.join('');
}

const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length;

const RULES: { message: string; test: (statement: string) => RegExpExecArray | null }[] = [
  { message: 'DROP TABLE removes a table the live app may still use', test: (s) => /\bdrop\s+table\b/i.exec(s) },
  {
    message: 'DROP COLUMN removes a column the live app may still use',
    // ALTER TABLE … DROP [COLUMN] name; not DROP CONSTRAINT, nor ALTER COLUMN … DROP DEFAULT / NOT NULL / IDENTITY / EXPRESSION.
    test: (s) => (/\balter\s+table\b/i.test(s) ? /\bdrop\s+(?:column\b|(?!constraint\b|default\b|not\b|identity\b|expression\b)\w)/i.exec(s) : null),
  },
  { message: 'TRUNCATE deletes every row of a table', test: (s) => /\btruncate\s+(?:table\s+)?(?:only\s+)?[\w"]/i.exec(s) },
  {
    message: 'DELETE without WHERE deletes every row of a table',
    test: (s) => {
      const match = /\bdelete\s+from\b/i.exec(s);
      return match && !/\bwhere\b/i.test(s.slice(match.index)) ? match : null;
    },
  },
  {
    message: 'renaming a table or a column breaks the live app, which still uses the old name',
    test: (s) => (/\balter\s+table\b/i.test(s) ? /\brename\s+(?!constraint\b)/i.exec(s) : null),
  },
];

/** The destructive statements in a migration's SQL, with their lines. */
export function destructiveStatements(file: string, sql: string): Finding[] {
  const code = blankNonCode(sql);
  const findings: Finding[] = [];
  let start = 0;
  for (const statement of code.split(';')) {
    for (const rule of RULES) {
      const match = rule.test(statement);
      if (match) findings.push({ file, line: lineAt(code, start + match.index), message: rule.message });
    }
    start += statement.length + 1;
  }
  return findings;
}

/** Everything wrong with a pull request's migration changes (before any override). */
export function checkMigrationChanges(input: {
  changes: Change[];
  /** The migration file names on the base branch. */
  baseFiles: string[];
  readFile: (path: string) => string;
}): Finding[] {
  const findings: Finding[] = [];
  const base = new Set(input.baseFiles);
  const versionOf = (name: string) => FILENAME.exec(name)?.[1] ?? null;
  const taken = new Set(input.baseFiles.map(versionOf).filter((version): version is string => version !== null));
  const newest = [...taken].sort().at(-1) ?? null;
  const nameOf = (path: string) => path.split('/').pop() ?? path;

  for (const change of input.changes) {
    const name = nameOf(change.path);
    const kind = change.status[0];
    if (kind === 'M') {
      findings.push({ file: change.path, line: 1, message: 'an applied migration was edited: write a new migration instead' });
      continue;
    }
    if (kind === 'D') {
      findings.push({ file: change.path, line: 1, message: 'an applied migration was deleted: write a new migration that reverses it instead' });
      continue;
    }
    if (kind === 'R' && change.from && base.has(nameOf(change.from))) {
      findings.push({ file: change.path, line: 1, message: `an applied migration was renamed (from ${nameOf(change.from)}): keep its name` });
      continue;
    }
    if (kind !== 'A' && kind !== 'R' && kind !== 'C') continue;
    if (!name.endsWith('.sql')) continue;

    const version = versionOf(name);
    if (!version) {
      findings.push({ file: change.path, line: 1, message: 'a migration is named <14-digit timestamp>_<name>.sql, e.g. 20261201000001_add_brand_logo.sql' });
    } else if (taken.has(version)) {
      findings.push({ file: change.path, line: 1, message: `the timestamp ${version} is already used by another migration` });
    } else {
      if (newest && version < newest) {
        findings.push({
          file: change.path,
          line: 1,
          message: `this migration sorts before ${newest}, the newest on the base branch: give it a later timestamp`,
        });
      }
      taken.add(version);
    }
    findings.push(...destructiveStatements(change.path, input.readFile(change.path)));
  }
  return findings;
}

/** Labels as the workflow passes them: comma or newline separated. */
export function parseLabels(value: string | undefined): string[] {
  return (value ?? '')
    .split(/[,\n]/)
    .map((label) => label.trim())
    .filter(Boolean);
}

/** `git diff --name-status -M` output as changes. */
export function parseNameStatus(output: string): Change[] {
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status, first, second] = line.split('\t');
      return second ? { status, from: first, path: second } : { status, path: first };
    });
}

const escapeData = (text: string) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

function main(): void {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf('--base');
  const base = baseIndex >= 0 ? args[baseIndex + 1] : 'origin/main';
  const git = (...gitArgs: string[]) => execFileSync('git', gitArgs, { encoding: 'utf8' });

  const mergeBase = git('merge-base', base, 'HEAD').trim();
  const changes = parseNameStatus(git('diff', '--name-status', '-M', `${mergeBase}...HEAD`, '--', MIGRATIONS_DIR));
  const baseFiles = git('ls-tree', '--name-only', `${base}:${MIGRATIONS_DIR}`).split('\n').filter(Boolean);
  const findings = checkMigrationChanges({ changes, baseFiles, readFile: (path) => git('show', `HEAD:${path}`) });

  const added = changes.filter((change) => change.status[0] === 'A').length;
  console.log(`Migrations compared with ${base}: ${changes.length} changed (${added} new).`);
  if (findings.length === 0) {
    console.log('Migration safety: OK.');
    return;
  }
  const approved = parseLabels(process.env.PR_LABELS).includes(OVERRIDE_LABEL);
  const level = approved ? 'warning' : 'error';
  for (const finding of findings) {
    console.log(`::${level} file=${finding.file},line=${finding.line},title=Migration safety::${escapeData(finding.message)}`);
  }
  if (approved) {
    console.log(
      `::warning::${findings.length} unsafe migration change(s) allowed by the "${OVERRIDE_LABEL}" label. Make sure the live app no longer needs what they remove.`,
    );
    return;
  }
  console.log(
    `::error::${findings.length} unsafe migration change(s). Make the migration backward compatible (docs/CICD.md, "Migration safety"), or, if it really must run, add the label "${OVERRIDE_LABEL}" to the pull request and re-run this job.`,
  );
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
