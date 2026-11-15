// Deploy notifications (deploy.yml and rollback.yml; docs/CICD.md, "Notifications"):
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/notify.ts email [--dry-run]
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/notify.ts issue-body
//
// Reads the run's outcome from the environment: NEEDS (the workflow's `toJSON(needs)`), WORKFLOW
// ("Deploy" or "Rollback"), SITE_URL, DEPLOY_URL, ROLLBACK_REASON and GitHub's own GITHUB_* variables.
// `email` sends one email through Resend: RESEND_API_KEY (a GitHub secret), NOTIFY_EMAIL_FROM and
// NOTIFY_EMAIL_TO (GitHub variables). Without them it only warns: email is optional, and a failed
// email never fails the run (the run's own status already says what happened). `issue-body` prints
// the Markdown of the "Production deploy failed" issue. Neither ever includes a secret.
import { pathToFileURL } from 'node:url';
import { rollbackSteps } from './rollback-steps.ts';

export interface JobResult {
  result: string;
}

export interface RunInfo {
  workflow: string;
  needs: Record<string, JobResult>;
  site: string;
  deployUrl: string;
  reason: string;
  repoUrl: string;
  runUrl: string;
  sha: string;
  actor: string;
}

/** The run failed when any job it waited for failed or was cancelled. */
export function outcome(needs: Record<string, JobResult>): { ok: boolean; failedJobs: string[] } {
  const failedJobs = Object.entries(needs)
    .filter(([, job]) => job.result === 'failure' || job.result === 'cancelled')
    .map(([name]) => name);
  return { ok: failedJobs.length === 0, failedJobs };
}

export function readRunInfo(env: NodeJS.ProcessEnv): RunInfo {
  let needs: Record<string, JobResult> = {};
  try {
    needs = JSON.parse(env.NEEDS ?? '{}') as Record<string, JobResult>;
  } catch {
    needs = {};
  }
  const repoUrl = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY ?? ''}`;
  return {
    workflow: env.WORKFLOW || 'Deploy',
    needs,
    site: env.SITE_URL ?? '',
    deployUrl: env.DEPLOY_URL ?? '',
    reason: env.ROLLBACK_REASON ?? '',
    repoUrl,
    runUrl: `${repoUrl}/actions/runs/${env.GITHUB_RUN_ID ?? ''}`,
    sha: (env.GITHUB_SHA ?? '').slice(0, 7),
    actor: env.GITHUB_ACTOR ?? '',
  };
}

const jobLines = (needs: Record<string, JobResult>) => Object.entries(needs).map(([name, job]) => `- ${name}: ${job.result}`);

export function emailContent(info: RunInfo): { subject: string; text: string } {
  const { ok, failedJobs } = outcome(info.needs);
  const what = info.workflow === 'Rollback' ? 'rollback' : 'deploy';
  const subject = ok ? `BDH production ${what} succeeded (${info.sha})` : `BDH production ${what} FAILED at ${failedJobs.join(', ')} (${info.sha})`;
  const lines = [
    `${info.workflow} of ${info.site || 'production'}: ${ok ? 'succeeded' : 'FAILED'}.`,
    '',
    `Commit: ${info.sha}${info.actor ? ` (by ${info.actor})` : ''}`,
    ...(info.reason ? [`Reason: ${info.reason}`] : []),
    ...(info.deployUrl ? [`Deployment: ${info.deployUrl}`] : []),
    `Run: ${info.runUrl}`,
    '',
    'Jobs:',
    ...jobLines(info.needs),
  ];
  if (!ok) lines.push('', 'What to do:', rollbackSteps(info.repoUrl));
  return { subject, text: lines.join('\n') };
}

export function issueBody(info: RunInfo): string {
  const { failedJobs } = outcome(info.needs);
  return [
    `**${info.workflow} failed** at: ${failedJobs.join(', ') || 'unknown'} (commit \`${info.sha}\`).`,
    '',
    `Run: ${info.runUrl}`,
    '',
    '**Jobs**',
    ...jobLines(info.needs),
    '',
    '**Roll back if production is broken**',
    '',
    rollbackSteps(info.repoUrl),
    '',
    'This issue closes itself when a later deploy succeeds.',
  ].join('\n');
}

async function sendEmail(info: RunInfo, dryRun: boolean): Promise<void> {
  const { RESEND_API_KEY: key, NOTIFY_EMAIL_FROM: from, NOTIFY_EMAIL_TO: to } = process.env;
  const { subject, text } = emailContent(info);
  if (dryRun) {
    console.log(JSON.stringify({ from: from ?? '<NOTIFY_EMAIL_FROM>', to: (to ?? '<NOTIFY_EMAIL_TO>').split(','), subject, text }, null, 2));
    return;
  }
  if (!key || !from || !to) {
    console.log(
      '::warning::No deploy email sent: set the secret RESEND_API_KEY and the variables NOTIFY_EMAIL_FROM and NOTIFY_EMAIL_TO (docs/CICD.md, "Notifications").',
    );
    return;
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: to.split(',').map((address) => address.trim()), subject, text }),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) console.log(`Deploy email sent: ${subject}`);
    else console.log(`::warning::The deploy email was not sent: Resend answered HTTP ${response.status}.`);
  } catch (error) {
    console.log(`::warning::The deploy email was not sent: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function main(): Promise<void> {
  const [command, flag] = process.argv.slice(2);
  const info = readRunInfo(process.env);
  if (command === 'email') await sendEmail(info, flag === '--dry-run');
  else if (command === 'issue-body') console.log(issueBody(info));
  else {
    console.log('Usage: notify.ts email [--dry-run] | issue-body');
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
