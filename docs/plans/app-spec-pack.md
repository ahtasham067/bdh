# Plan: the app's specifications and designs on `main` (`docs/APP`)

## Context

The mobile app's specification lives in `docs/APP`. That folder holds:

- the features, screens and flows, business rules, API contract and `openapi.yaml`, non-functional rules, test plan, readiness audit and the owner's steps;
- the designs: PNGs, their HTML/CSS/JS sources and a PDF book.

All of it exists only on the local branch `docs/app-readiness-pack`, worked in the `bdh-app-design` worktree. That branch has 40 commits, never pushed, all inside `docs/APP`.

Because of that, the app repository pins its contract (`bdh-app/openapi/PINNED_COMMIT`) to a commit no other machine can fetch, and no later change to the specification can follow the normal flow (a branch from `main`, a pull request, a merge).

## Changes

1. A new branch from `main`, `docs/app-spec-pack`, with `docs/app-readiness-pack` merged into it.
   - It is a merge commit, so the 40 commits keep their history and nothing is rewritten.
   - It adds 138 files, all under `docs/APP` (plus this plan): about 47 MB, the largest file a 14.7 MB PDF, all under GitHub's 100 MB limit.
2. `docs/APP/YOU_MUST_DO.md`:
   - The developer-account lines named the owner. `scripts/ci/check-env.ts` refuses the old shop's name, which is also the owner's surname, so the lines now say "your own name". The check stays as it is.
   - The privacy-policy row is brought up to date. The website's policy already covers push, the app version, Firebase/Expo, location (never asked) and deletion. Still missing: crash reports, and a statement that the app itself does no tracking (the Meta Pixel and analytics it describes are the website's). "Location on request" was out of date: nothing reads the location. `DATA_AND_SECURITY.md` says the same.
3. `docs/APP/STACK_AND_PLAN.md`: a status line. App milestones M1–M6 and server milestones M0a–M0f are merged, and the parity work is tracked in `bdh-app/docs/AUTOPILOT_STATE.md`.

Nothing outside `docs/APP` and `docs/plans` changes: no code, no migrations, no environment variables.

## Checks

- Prettier on every changed formattable file: the Markdown, YAML, JS, CSS and JSON of the design sources all pass.
- `check-env.ts`: passes after the rewording.
- ESLint on `docs/APP`: clean. `tsc` doesn't include `.js` files.
- gitleaks over the 40 commits: no leaks.
- On the pull request: every required check, and the full end-to-end suite (label `run-e2e`).
- After merging: Deploy green to the end (same application code).

## After merging

- The app re-pins its contract to the merge commit: `npm run api:sync -- <commit>`, in the app's next pull request.
- From then on, specification changes start from `main` like any other change.
- The `bdh-app-design` worktree moves to a new branch from `main` whenever a document changes.
