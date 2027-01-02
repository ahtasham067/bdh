// Did the merged pull request's CI already pass on exactly this content, so that running the same checks
// again would prove nothing new?
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/already-passed.ts
//
// deploy.yml asks before its quick checks (docs/CICD.md, "Checks that already passed"). Reads GITHUB_SHA
// (the commit), GITHUB_REPOSITORY and GH_TOKEN (the run's own token, `contents: read` and `actions: read`),
// and writes `passed=true|false` to GITHUB_OUTPUT.
//
// A pull request's run tests GitHub's merge of its branch into main, not the commit that lands on main. The
// two hold the same files only when the branch already contained main's tip (the merge brought in nothing
// new) and the merge commit's tree is the branch's own tree. Both are checked. Anything else, a squashed or
// rebased merge, a run that isn't finished, an error from GitHub: not passed, so the checks run.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export interface WorkflowRun {
  id: number;
  event: string;
  head_sha: string;
  conclusion: string | null;
}

interface Commit {
  commit: { tree: { sha: string } };
  parents: { sha: string }[];
}

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

interface Source {
  repository: string;
  token: string;
  api?: string;
}

async function github<T>({ repository, token, api = 'https://api.github.com' }: Source, fetcher: Fetcher, path: string): Promise<T> {
  const response = await fetcher(`${api}/repos/${repository}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status} for ${path.split('?')[0]}`);
  return (await response.json()) as T;
}

/** The head of the pull request that `sha` merged, when its CI tested exactly the files of `sha`; else null. */
export async function identicalPullRequestHead(sha: string, source: Source, fetcher: Fetcher = fetch): Promise<string | null> {
  const merge = await github<Commit>(source, fetcher, `/commits/${sha}`);
  if (merge.parents.length !== 2) return null;
  const [base, head] = merge.parents.map((parent) => parent.sha);
  const branch = await github<Commit>(source, fetcher, `/commits/${head}`);
  if (branch.commit.tree.sha !== merge.commit.tree.sha) return null;
  const { behind_by: behind } = await github<{ behind_by: number }>(source, fetcher, `/compare/${base}...${head}?per_page=1`);
  return behind === 0 ? head : null;
}

/** The pull request's successful run of ci.yml that vouches for the content of `sha`, or null. Throws when GitHub can't be asked. */
export async function findPassingRun(sha: string, source: Source, fetcher: Fetcher = fetch): Promise<WorkflowRun | null> {
  const head = await identicalPullRequestHead(sha, source, fetcher);
  if (!head) return null;
  const { workflow_runs: runs } = await github<{ workflow_runs: WorkflowRun[] }>(
    source,
    fetcher,
    `/actions/workflows/ci.yml/runs?head_sha=${head}&event=pull_request&per_page=100`,
  );
  return runs.find((run) => run.head_sha === head && run.event === 'pull_request' && run.conclusion === 'success') ?? null;
}

async function main(): Promise<void> {
  const sha = (process.env.GITHUB_SHA ?? '').trim();
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  const token = process.env.GH_TOKEN ?? '';
  let passed = false;
  let line: string;
  if (!/^[0-9a-f]{40}$/.test(sha) || !repository || !token) {
    line = 'The commit, the repository or the token is missing: running the checks.';
  } else {
    try {
      const run = await findPassingRun(sha, { repository, token, api: process.env.GITHUB_API_URL || undefined });
      passed = run !== null;
      line = run
        ? `The pull request's CI already passed on exactly the content of ${sha.slice(0, 7)} (run ${run.id}): the checks are not run again.`
        : `No pull request's CI passed on exactly the content of ${sha.slice(0, 7)}: running the checks.`;
    } catch (error) {
      line = `GitHub could not be asked (${error instanceof Error ? error.message : String(error)}): running the checks.`;
    }
  }
  console.log(line);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `passed=${passed}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
