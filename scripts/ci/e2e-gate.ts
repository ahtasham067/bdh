// Has the full end-to-end suite (.github/workflows/e2e.yml) passed on this exact commit?
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/e2e-gate.ts
//
// deploy.yml asks before it deploys (docs/CICD.md, "The end-to-end gate"): yes, and the suite is not run
// again; no, and deploy.yml runs it itself and deploys only if it passes. e2e.yml asks at night, to skip
// a commit that already passed. Reads E2E_GATE_SHA (the commit; GITHUB_SHA by default), GITHUB_REPOSITORY
// and GH_TOKEN (the run's own token, `actions: read`), and writes `passed=true|false` to GITHUB_OUTPUT.
//
// Only a job named "Full end-to-end tests" that ended in success counts: a skipped, cancelled or failed
// one never does. Only runs that tested the commit itself count (a push, the nightly run, a manual run,
// deploy.yml's own call): a pull request's run tests GitHub's merge of the branch into main, which is
// another commit. When GitHub can't be asked, the answer is no, so the suite runs.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SUITE_JOB = 'Full end-to-end tests';

/** The events whose runs check out exactly the commit they report (`head_sha`). */
export const EXACT_COMMIT_EVENTS = ['push', 'schedule', 'workflow_dispatch'] as const;

export interface WorkflowRun {
  id: number;
  event: string;
  head_sha: string;
  name?: string;
}

export interface WorkflowJob {
  name: string;
  conclusion: string | null;
}

/** The suite's job, run directly ("Full end-to-end tests") or called by deploy.yml ("Full end-to-end / Full end-to-end tests"). */
export function isSuiteJob(name: string): boolean {
  return name === SUITE_JOB || name.endsWith(` / ${SUITE_JOB}`);
}

/** The runs that may vouch for the commit: its own, from an event that checks out exactly that commit. */
export function candidateRuns(sha: string, runs: readonly WorkflowRun[]): WorkflowRun[] {
  return runs.filter((run) => run.head_sha === sha && (EXACT_COMMIT_EVENTS as readonly string[]).includes(run.event));
}

/** The first run whose suite job succeeded, or null. */
export function passingRun(sha: string, runs: readonly WorkflowRun[], jobsByRun: ReadonlyMap<number, readonly WorkflowJob[]>): WorkflowRun | null {
  for (const run of candidateRuns(sha, runs)) {
    if ((jobsByRun.get(run.id) ?? []).some((job) => isSuiteJob(job.name) && job.conclusion === 'success')) return run;
  }
  return null;
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

async function github<T>(fetcher: Fetcher, api: string, token: string, path: string): Promise<T> {
  const response = await fetcher(`${api}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status} for ${path.split('?')[0]}`);
  return (await response.json()) as T;
}

/** Asks GitHub for the commit's runs and their jobs (every attempt). Throws when GitHub can't be asked. */
export async function findPassingRun(
  { sha, repository, token, api = 'https://api.github.com' }: { sha: string; repository: string; token: string; api?: string },
  fetcher: Fetcher = fetch,
): Promise<WorkflowRun | null> {
  const { workflow_runs: runs } = await github<{ workflow_runs: WorkflowRun[] }>(
    fetcher,
    api,
    token,
    `/repos/${repository}/actions/runs?head_sha=${sha}&per_page=100`,
  );
  const jobsByRun = new Map<number, WorkflowJob[]>();
  for (const run of candidateRuns(sha, runs)) {
    const { jobs } = await github<{ jobs: WorkflowJob[] }>(fetcher, api, token, `/repos/${repository}/actions/runs/${run.id}/jobs?filter=all&per_page=100`);
    jobsByRun.set(run.id, jobs);
  }
  return passingRun(sha, runs, jobsByRun);
}

async function main(): Promise<void> {
  const sha = (process.env.E2E_GATE_SHA || process.env.GITHUB_SHA || '').trim();
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  const token = process.env.GH_TOKEN ?? '';
  let passed = false;
  let line: string;
  if (!/^[0-9a-f]{40}$/.test(sha) || !repository || !token) {
    line = 'The commit, the repository or the token is missing: the full end-to-end suite counts as not passed.';
  } else {
    try {
      const run = await findPassingRun({ sha, repository, token, api: process.env.GITHUB_API_URL || undefined });
      passed = run !== null;
      line = run
        ? `The full end-to-end suite already passed on ${sha.slice(0, 7)} (run ${run.id}, ${run.event}).`
        : `The full end-to-end suite has not passed on ${sha.slice(0, 7)} yet.`;
    } catch (error) {
      line = `GitHub could not be asked (${error instanceof Error ? error.message : String(error)}): the suite counts as not passed.`;
    }
  }
  console.log(line);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `passed=${passed}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
