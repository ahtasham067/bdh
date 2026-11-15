// What to do when a production deploy goes wrong (docs/CICD.md, "Rollback"): printed by the smoke test,
// the failure issue and the failure email, so whoever reads one of them has the steps at hand.

export function rollbackSteps(repoUrl: string): string {
  return [
    '1. App (instant): GitHub → Actions → "Rollback" → Run workflow (leave "target" empty for the previous production deployment). Or Vercel → the project → Deployments → the last good one → "Instant Rollback".',
    '2. Database: migrations are additive (docs/CICD.md, "Migration safety"), so the previous app keeps working on the new schema. Fix forward with a new migration in a pull request.',
    "3. Only if data was damaged: restore the encrypted backup this run uploaded (the run's artifacts → db-backup-…; docs/CICD.md, \"Restore the database\"), or Supabase → Database → Backups.",
    `Workflows: ${repoUrl}/actions`,
  ].join('\n');
}
