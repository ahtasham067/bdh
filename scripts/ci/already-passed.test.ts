import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { findPassingRun, identicalPullRequestHead, type WorkflowRun } from './already-passed.ts';

const MERGE = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);
const SOURCE = { repository: 'owner/repo', token: 'token', api: 'https://api.test' };

interface Repo {
  mergeTree?: string;
  headTree?: string;
  parents?: string[];
  behind?: number;
  runs?: WorkflowRun[];
}

/** GitHub's answers for a pull request (HEAD) merged into BASE as MERGE, by default with identical content. */
function githubWith({ mergeTree = 'tree', headTree = 'tree', parents = [BASE, HEAD], behind = 0, runs = [] }: Repo) {
  const asked: string[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer token');
    const path = url.replace('https://api.test/repos/owner/repo', '');
    asked.push(path);
    const answers: Record<string, unknown> = {
      [`/commits/${MERGE}`]: { commit: { tree: { sha: mergeTree } }, parents: parents.map((sha) => ({ sha })) },
      [`/commits/${HEAD}`]: { commit: { tree: { sha: headTree } }, parents: [{ sha: BASE }] },
      [`/compare/${BASE}...${HEAD}?per_page=1`]: { behind_by: behind },
      [`/actions/workflows/ci.yml/runs?head_sha=${HEAD}&event=pull_request&per_page=100`]: { workflow_runs: runs },
    };
    assert.ok(path in answers, `unexpected request: ${path}`);
    return new Response(JSON.stringify(answers[path]), { status: 200 });
  };
  return { fetcher, asked };
}

const run = (id: number, conclusion: string | null = 'success', event = 'pull_request', head_sha = HEAD): WorkflowRun => ({ id, event, head_sha, conclusion });

describe('already passed', () => {
  test("the merged pull request's head, only when its CI tested the same files", async () => {
    const head = (repo: Repo) => identicalPullRequestHead(MERGE, SOURCE, githubWith(repo).fetcher);
    assert.equal(await head({}), HEAD);
    assert.equal(await head({ behind: 1 }), null, 'main had moved on since the branch');
    assert.equal(await head({ mergeTree: 'edited while merging' }), null);
    assert.equal(await head({ parents: [BASE] }), null, 'a squashed merge or a direct push');
    assert.equal(await head({ parents: [BASE, HEAD, BASE] }), null);
  });

  test('a successful run of that head counts; a failed, cancelled, skipped or unfinished one never does', async () => {
    const found = async (...runs: WorkflowRun[]) => (await findPassingRun(MERGE, SOURCE, githubWith({ runs }).fetcher))?.id ?? null;
    assert.equal(await found(run(1, 'failure'), run(2)), 2);
    for (const conclusion of ['failure', 'cancelled', 'skipped', null]) assert.equal(await found(run(1, conclusion)), null, String(conclusion));
    assert.equal(await found(), null, 'no run');
    assert.equal(await found(run(1, 'success', 'workflow_dispatch')), null, 'another event');
    assert.equal(await found(run(1, 'success', 'pull_request', BASE)), null, 'another commit');
  });

  test('the runs are not even asked for when the content differs', async () => {
    const { fetcher, asked } = githubWith({ behind: 2, runs: [run(1)] });
    assert.equal(await findPassingRun(MERGE, SOURCE, fetcher), null);
    assert.deepEqual(asked, [`/commits/${MERGE}`, `/commits/${HEAD}`, `/compare/${BASE}...${HEAD}?per_page=1`]);
  });

  test('an error from GitHub is thrown (the caller runs the checks)', async () => {
    const fetcher = async () => new Response('{}', { status: 502 });
    await assert.rejects(findPassingRun(MERGE, SOURCE, fetcher), /HTTP 502/);
  });
});
