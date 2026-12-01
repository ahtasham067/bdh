import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { candidateRuns, findPassingRun, isSuiteJob, passingRun, type WorkflowJob, type WorkflowRun } from './e2e-gate.ts';

const SHA = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);

describe('end-to-end gate', () => {
  test('the suite job, run directly or called by deploy.yml', () => {
    assert.equal(isSuiteJob('Full end-to-end tests'), true);
    assert.equal(isSuiteJob('Full end-to-end / Full end-to-end tests'), true);
    assert.equal(isSuiteJob('Smoke tests and API parity'), false);
    assert.equal(isSuiteJob('Full end-to-end passed for this commit'), false);
  });

  test("only the commit's own runs from push, schedule or a manual run vouch for it", () => {
    const runs: WorkflowRun[] = [
      { id: 1, event: 'push', head_sha: SHA },
      { id: 2, event: 'pull_request', head_sha: SHA },
      { id: 3, event: 'schedule', head_sha: SHA },
      { id: 4, event: 'workflow_dispatch', head_sha: OTHER },
      { id: 5, event: 'workflow_dispatch', head_sha: SHA },
    ];
    assert.deepEqual(
      candidateRuns(SHA, runs).map((run) => run.id),
      [1, 3, 5],
    );
  });

  test('passes only on a suite job that succeeded: skipped, cancelled, failed and other jobs never count', () => {
    const runs: WorkflowRun[] = [
      { id: 1, event: 'push', head_sha: SHA },
      { id: 2, event: 'schedule', head_sha: SHA },
      { id: 3, event: 'pull_request', head_sha: SHA },
    ];
    const jobs = (entries: [number, WorkflowJob[]][]) => new Map(entries);
    const notYet = jobs([
      [
        1,
        [
          { name: 'Full end-to-end / Full end-to-end tests', conclusion: 'skipped' },
          { name: 'Typecheck, lint, unit tests, build', conclusion: 'success' },
        ],
      ],
      [2, [{ name: 'Full end-to-end tests', conclusion: 'cancelled' }]],
      [3, [{ name: 'Full end-to-end tests', conclusion: 'success' }]],
    ]);
    assert.equal(passingRun(SHA, runs, notYet), null);
    assert.equal(passingRun(SHA, runs, jobs([[2, [{ name: 'Full end-to-end tests', conclusion: 'failure' }]]])), null);
    assert.equal(passingRun(SHA, runs, jobs([[2, [{ name: 'Full end-to-end tests', conclusion: null }]]])), null);
    assert.equal(passingRun(SHA, runs, jobs([[1, [{ name: 'Full end-to-end / Full end-to-end tests', conclusion: 'success' }]]]))?.id, 1);
    assert.equal(passingRun(OTHER, runs, jobs([[1, [{ name: 'Full end-to-end tests', conclusion: 'success' }]]])), null);
  });

  test('asks GitHub for the runs of the commit, then the jobs of every attempt', async () => {
    const asked: string[] = [];
    const fetcher = async (url: string, init: RequestInit) => {
      asked.push(url);
      assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer token');
      const body = url.includes('/jobs')
        ? { jobs: [{ name: 'Full end-to-end / Full end-to-end tests', conclusion: 'success' }] }
        : {
            workflow_runs: [
              { id: 7, event: 'pull_request', head_sha: SHA },
              { id: 8, event: 'push', head_sha: SHA },
            ],
          };
      return new Response(JSON.stringify(body), { status: 200 });
    };
    const run = await findPassingRun({ sha: SHA, repository: 'owner/repo', token: 'token', api: 'https://api.test' }, fetcher);
    assert.equal(run?.id, 8);
    assert.deepEqual(asked, [
      `https://api.test/repos/owner/repo/actions/runs?head_sha=${SHA}&per_page=100`,
      'https://api.test/repos/owner/repo/actions/runs/8/jobs?filter=all&per_page=100',
    ]);
  });

  test('an error from GitHub is thrown (the caller counts the suite as not passed)', async () => {
    const fetcher = async () => new Response('{}', { status: 502 });
    await assert.rejects(findPassingRun({ sha: SHA, repository: 'owner/repo', token: 'token' }, fetcher), /HTTP 502/);
  });
});
