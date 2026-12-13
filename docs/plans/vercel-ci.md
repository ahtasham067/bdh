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

- No migrations, no API change, no environment variables. Turborepo's strict env mode passes a task the variables `turbo.json` lists (none), `NEXT_PUBLIC_*` and its built-in pass-through list (`PATH`, `HOME`, `VERCEL_*`, `NEXT_*`, `TURBO_*`, `GITHUB_*` …); no project secret uses those prefixes, and the docs now say none may.
- GitHub Actions stay the required checks; nothing in `.github/workflows` changes.
- Production builds are not affected: `turbo.json` has no `build` task, and `deploy.yml` builds with `vercel build --prod` as before.

## Checks before merging

- Locally: `./run-tests.sh` (types, Jest, parity and CI script tests, pgTAP), `npm run lint`, `npm run build`, `scripts/ci/check-migrations.ts`, `scripts/ci/check-env.ts`, `bash scripts/ci/format-check.sh origin/main`, and `npx turbo run lint typecheck parity:typecheck test parity:test ci:test` (the Vercel CI tasks, here on Node 22; Vercel CI picks its own Node.js version).
- On the pull request: every required check, the full end-to-end suite (label `run-e2e`, as every website pull request gets) and the Vercel CI commit status reading "6 tasks passed" (a run that matched no task would also be green).
- After merging: the Deploy workflow green to the end (its end-to-end gate, backup, migrations dry run, deploy, smoke test).

## Risks and rollback

- Cost: Vercel CI is billed in CPU minutes on the Vercel team's plan. With no `inputs`, nearly every push runs all six tasks; only a re-run of an identical tree is a cache hit.
- Rollback: revert the merge commit with a new pull request (commits without `turbo.json` get no Vercel CI status), and switch Vercel CI off at team level with `vercel ci disable --scope <team>` from a checkout. The workflows themselves are untouched.
