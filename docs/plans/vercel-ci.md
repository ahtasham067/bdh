# Plan: Vercel CI beside GitHub Actions (PR #30)

## Context

Built on 2026-12-01 (commit `9b98589`, PR #30, branch `ci/vercel-ci-setup`); Vercel CI was enabled for this repository on the Vercel team before the branch was pushed. The pull request stayed open while M0d (#31) and M0e (#33) merged, so the branch is brought up to date by merging `main` into it (no rebase, no force-push). The merge had no conflicts and `package-lock.json` still matches `package.json` (`npm install --package-lock-only` changes nothing).

## What changes

| File                | Change                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| `turbo.json`        | Six tasks tagged `ci`: `lint`, `typecheck`, `parity:typecheck`, `test`, `parity:test`, `ci:test`   |
| `package.json`/lock | `turbo` as a dev dependency                                                                        |
| `.gitignore`        | `.turbo/` (Turborepo's local cache)                                                                |
| `docs/CI.md`        | "Vercel CI (beside GitHub Actions)": what runs, what is left out and why, cost, how to turn it off |
| `CLAUDE.md`         | One sentence in the CI paragraph pointing at that section                                          |

- No migrations, no API change, no environment variables: the tasks read no secret (Turborepo's strict env mode passes only the variables `turbo.json` lists, and it lists none).
- GitHub Actions stay the required checks; nothing in `.github/workflows` changes.
- Production builds are not affected: `turbo.json` has no `build` task, and `deploy.yml` builds with `vercel build --prod` as before.

## Checks before merging

- Locally: `./run-tests.sh` (types, Jest, parity and CI script tests, pgTAP), `npm run lint`, `npm run build`, `scripts/ci/check-migrations.ts`, `scripts/ci/check-env.ts`, `bash scripts/ci/format-check.sh origin/main`, and `npx turbo run lint typecheck parity:typecheck test parity:test ci:test` (the exact Vercel CI tasks).
- On the pull request: every required check, the full end-to-end suite (label `run-e2e`) and the Vercel CI check green.
- After merging: the Deploy workflow green to the end (its end-to-end gate, backup, migrations dry run, deploy, smoke test).

## Risks and rollback

- Vercel CI is billed in CPU minutes on the Vercel team's plan; a task whose inputs did not change is a cache hit. It can be switched off without a code change (`vercel ci disable --scope <team>`, docs/CI.md).
- If anything goes wrong after merging, revert the merge commit with a new pull request; the workflows themselves are untouched.
