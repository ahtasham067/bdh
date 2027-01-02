# Pre-merge checks (CI)

Every pull request into `main` runs the checks below; this page has the details of each. A change can
reach production only through a pull request whose checks passed. Production then deploys from `main`
through `.github/workflows/deploy.yml`, which runs the smoke tests again (and the quick checks, unless
they passed on exactly the merged content), backs up the database, applies the migrations, deploys to
Vercel and smoke-tests the live site. `docs/CICD.md` is the manual for the whole pipeline: the one-time
setup on GitHub, Vercel and Supabase, branch protection, secrets, previews and rollback.

**The full end-to-end suite (`.github/workflows/e2e.yml`) is label or manual only.** Add the label
`run-e2e` to every pull request that touches checkout, payments, admin, migrations, Leopards or orders
(`docs/CICD.md`, "When to run the full end-to-end suite"). No schedule and no deploy runs it for you.

**A pull request that changes only documentation** (`*.md` files and `docs/`) skips `ci.yml`. The secret
scan, CodeQL and the dependency review still run. Two small checks are missed: Prettier (run
`npx prettier --check <files>` yourself), and `check-env.ts`, which reads every tracked file, so a
reference to the old shop in a document fails the next pull request that changes code.

The stack the checks are built for:

- Next.js 16 with TypeScript and an in-process backend.
- Supabase (Postgres) with SQL migrations and pgTAP tests.
- Playwright for browser tests.
- Hosting on Vercel, deployed to production only by `deploy.yml` (`vercel.json`: Vercel's Git integration builds previews of branches, never `main`).

No check uses a production secret:

- The database and browser tests run on a local Supabase stack inside the runner.
- Cloudinary, Resend, WhatsApp, PayFast and the courier are mocked by the test stack (`scripts/parity/`).
- Every key the tests use is a fake test value.
- Each workflow token can only read the code. "Migration safety" may also read the pull request's labels, and CodeQL may write its findings to code scanning.

## The workflows and their jobs

| Workflow / job (the status check's name)                              | What it runs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Fails when                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **CI / Typecheck, lint, unit tests, build**                           | `npm ci` (locked versions, npm cache); Prettier on the changed files; `scripts/ci/check-env.ts`; `tsc` (app and scripts); ESLint; Jest with coverage (summary on the run's page, report as an artifact); the parity harness's own tests; `npm run ci:test` (the pipeline scripts' tests); `next build`; bundle size                                                                                                                                                                                                                                                | The lockfile is out of date, a changed file is unformatted, the code reads a variable that `.env.example` doesn't document (or it documents one nothing reads, or a tracked file names the old shop, its URLs or its keys), a lint **error** (warnings are reported only), a type error, a failing unit test, or a broken build. The bundle size only warns. |
| **CI / Migration safety**                                             | `scripts/ci/check-migrations.ts` against the base branch (`docs/CICD.md`, section 7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | An applied migration was edited, or a new one is destructive (DROP TABLE, DROP COLUMN, TRUNCATE, DELETE without WHERE, a rename) without the label `allow-destructive-migration`.                                                                                                                                                                            |
| **CI / Migrations and database tests**                                | `supabase db reset` on a fresh empty database (every migration in order, then the seed), `supabase test db` (pgTAP), `supabase db lint --level error`                                                                                                                                                                                                                                                                                                                                                                                                              | A migration fails to apply, a database test fails, or a SQL function doesn't compile against the schema.                                                                                                                                                                                                                                                     |
| **CI / Smoke tests and API parity**                                   | The test stack (production build plus mocks); Playwright `@smoke` (`e2e/smoke.spec.ts`); the API parity check against the Rails golden master                                                                                                                                                                                                                                                                                                                                                                                                                      | A smoke test fails, or the API's responses differ from the golden master.                                                                                                                                                                                                                                                                                    |
| **Full end-to-end / Full end-to-end tests** (not required; `e2e.yml`) | The test stack; every other Playwright test (`--grep-invert @smoke`), split into 3 shards that run at the same time; Lighthouse in one of them. Label or manual only: on a pull request with the label `run-e2e`, or started by hand                                                                                                                                                                                                                                                                                                                               | An end-to-end test fails. Lighthouse only reports.                                                                                                                                                                                                                                                                                                           |
| **Security / Dependency audit and secret scan** (`security.yml`)      | `npm audit --omit=dev --audit-level=high` (plus a full audit, advisory); gitleaks over the whole Git history                                                                                                                                                                                                                                                                                                                                                                                                                                                       | A High or Critical advisory in a shipped dependency, or a committed secret.                                                                                                                                                                                                                                                                                  |
| **CodeQL / CodeQL (javascript-typescript)**                           | GitHub CodeQL with the `security-extended` queries; also every Monday. Needs code scanning: a public repository, or GitHub Code Security with the repository variable `CODE_SECURITY` = `true`; otherwise skipped                                                                                                                                                                                                                                                                                                                                                  | A new code-scanning alert, if you require it (below).                                                                                                                                                                                                                                                                                                        |
| **Dependency review / Dependency review**                             | `actions/dependency-review-action` on the pull request's changed dependencies (a public repository, or GitHub Code Security with `CODE_SECURITY` = `true`; either way only with the dependency graph on, which the job checks first by asking GitHub for the same comparison: 403 while the graph is off); otherwise `scripts/ci/check-dependencies.ts`, with a warning when the dependency graph is what is missing: the same rules on the package versions `package-lock.json` adds or changes, from `npm audit` (lockfile only) and the npm registry's licenses | A newly added dependency with a High or Critical vulnerability, or a GPL/AGPL license.                                                                                                                                                                                                                                                                       |

Details per check:

- **Formatting.** The code predates Prettier, so only files a change touches are checked. A file gets formatted the first time a change edits it: `npx prettier --write <file>`. `.prettierrc.json` follows the existing style (single quotes, wide lines), and `.prettierignore` skips generated files, the golden master and SQL.
- **Coverage** is measured over `lib/` (the shared and server code the unit tests are for) and reported. No threshold is enforced yet, so a coverage drop never blocks a merge; add `coverageThreshold` to `jest.config.js` once you want one.
- **Smoke tests** cover:
  - the home page and the products page;
  - brand and category browsing;
  - a product page;
  - add to cart;
  - the checkout's delivery step (delivery or pickup, the city, the charge);
  - checkout with cash on delivery, and with PayFast through the sandbox mock;
  - admin login and adding a product as admin.

  They are the only browser tests on every pull request, and they run again before every deploy. The
  rest of the suite is in `e2e.yml`, label or manual only.

- **Browsers.** Playwright drives the runner's own Google Chrome (`playwright.config.ts`, channel `chrome`), as Lighthouse does, so no job downloads a browser and there is none to cache.
- **Supabase's ports.** The local stack uses 26420–26429 (`supabase/config.toml`; API 26421, database 26422), below Linux's ephemeral port range (32768–60999), from which the kernel gives outgoing connections their local port. Inside that range an image pull or a download could hold a port when `supabase start` binds it, and the start failed now and then with `address already in use`, even with the ports reserved first (`sysctl net.ipv4.ip_local_reserved_ports` can't take back a port already held). Below it nothing can. `scripts/ci/supabase-ports.test.ts` (`npm run ci:test`) fails if a port of `config.toml` moves back into the range or repeats, and the jobs that start Supabase check that the runner's range still starts above the highest port (`scripts/ci/supabase-ports-check.sh`).
- **Lighthouse** (in `e2e.yml`) scores performance, accessibility, best practices and SEO on `/`, `/products`, a category, `/brands` and a product page (`lighthouserc.json`). The reports are in the run's artifacts. Scores below the targets are warnings.
- **Bundle size**: the gzipped browser JavaScript, against a budget of 1100 kB in total and 250 kB per file (`BUNDLE_BUDGET_KB`, `BUNDLE_FILE_BUDGET_KB`). Going over shows a warning on the run.
- **Secret scan**: gitleaks reads every commit of every branch. A finding that is not a real secret (a fake value in a test) is marked on its line with `// gitleaks:allow`. If it is already in history, add its fingerprint (from `gitleaks git --verbose`) to `.gitleaksignore` with a comment. A real secret is never ignored: rotate it at its provider first, then remove it from history.

## Vercel CI (beside GitHub Actions)

[Vercel CI](https://vercel.com/docs/ci) (beta) runs the quick checks again on Vercel's machines, on every push to any branch (not only pull requests), and posts its result on the commit. It replaces nothing: the required checks stay the GitHub jobs above, and the workflows are unchanged.

It runs the `turbo.json` tasks tagged `ci` (its commit status reads "6 tasks passed"), each the package script of the same name, each on its own machine (2 CPUs and 4 GB by default). Its Node.js version is Vercel CI's own (24 by default, per Vercel's documentation; this repository doesn't set it), while production and the GitHub workflows use Node 22 (`engines`): a failure that only Vercel CI shows can be that difference.

| Task               | Script                                     |
| ------------------ | ------------------------------------------ |
| `lint`             | `eslint .`                                 |
| `typecheck`        | `tsc --noEmit`                             |
| `parity:typecheck` | `tsc -p scripts/tsconfig.json`             |
| `test`             | `jest --passWithNoTests`                   |
| `parity:test`      | `node --test scripts/parity/lib/*.test.ts` |
| `ci:test`          | `node --test scripts/ci/*.test.ts`         |

- **Left out:** `build` (the costliest task, and `ci.yml` builds every pull request already), Prettier (`format-check.sh` compares with a pull request's base, which a push doesn't have), `check-env.ts`, `check-migrations.ts` and the bundle size (scripts, not package tasks), the database, smoke, parity and end-to-end jobs (they need the local Supabase stack), and the audits.
- **No secrets.** Turborepo's strict mode hands a task the variables `turbo.json` lists (none), Next.js's `NEXT_PUBLIC_*`, and Turborepo's built-in pass-through list (`PATH`, `HOME`, `TZ`, `VERCEL_*`, `NEXT_*`, `TURBO_*`, `GITHUB_*`, `RUNNER_*`, `COREPACK_*` and a few more), which is not part of the cache key. So never give a secret a name with one of those prefixes. The tests that read `VERCEL_ENV` or `VERCEL_PROJECT_PRODUCTION_URL` (`lib/site.ts`) set or clear them themselves. Add a variable to a task's `env` only when its check needs it.
- **Cost:** billed in CPU minutes (installing takes 4 CPUs, each task 2), on the Vercel team's plan. The tasks set no `inputs`, so each one's cache key is the whole tree (every tracked file, `package.json`, the lockfile and `turbo.json`): nearly every push runs all six, and only a re-run of an identical tree is a cache hit.
- **Locally:** `npx turbo run lint typecheck parity:typecheck test parity:test ci:test` (results cached in `.turbo/`, ignored by Git and by `.vercelignore`). Turborepo sends anonymous usage data unless you run `npx turbo telemetry disable` once or set `TURBO_TELEMETRY_DISABLED=1`. The `npm run …` commands below are unchanged.
- **Switched on outside this repository:** Vercel CI is a team-level setting for this repository (`docs/CICD.md` 3.14). Turning it off: `vercel ci disable --scope <team>`, run from a checkout (Vercel CLI 64.3.1 or later; it finds the repository from the checkout's `origin`). A commit without `turbo.json` gets no Vercel CI status (the `main` commits before it have none). `turbo.json` can stay; nothing else reads its tags.
- **Production and preview builds** keep running `next build`: `turbo.json` has no `build` task, and a root `turbo.json` changes their commands only for a monorepo project with a root directory. Before ever adding a `build` task, pin `buildCommand` and `installCommand` in `vercel.json`: otherwise Vercel's detection would switch a re-imported project to `turbo run build`.

## Run the checks locally

```bash
npm ci
bash scripts/ci/format-check.sh origin/main      # or: npx prettier --check <files>
npm run lint && npm run typecheck && npm run parity:typecheck
npm run test:coverage && npm run parity:test && npm run ci:test
npm run build && node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/bundle-size.ts
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/check-env.ts
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/check-migrations.ts --base origin/main
supabase start && npm run db:reset && supabase test db && supabase db lint --level error
PARITY_NEXT_PORT=3100 npm run parity:serve        # in another terminal:
E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test --grep @smoke
E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test --grep-invert @smoke
npx @lhci/cli@0.14.0 autorun --config=lighthouserc.json   # with the test stack still running
npm audit --omit=dev --audit-level=high
```

`./run-tests.sh` (the pre-commit hook) runs the fast subset. To run the workflows themselves locally, use
[`act`](https://github.com/nektos/act) (needs Docker): `act pull_request -j checks`. The `database`,
`smoke` and `e2e` jobs start Docker containers of their own, which `act` handles poorly. Run those three with
the commands above.

## What you set up on GitHub

Nothing below can be done from the repository's files. It needs the repository's admin, in the GitHub web UI.

- **Branch protection, the `production` environment, secrets, variables and Actions settings:** `docs/CICD.md`, sections 3.10 to 3.13. The ruleset requires the four `CI / …` checks and the `Security / …` check above (not "Full end-to-end tests": a skipped required check counts as passed, so it would prove nothing). Section 3.12 says what that means for documentation-only pull requests.
- **CodeQL and Dependency review** can be required too: add `CodeQL (javascript-typescript)` and `Dependency review` to the same ruleset once each has run clean on a pull request (a skipped CodeQL counts as passed). Optionally also **Require code scanning results** (CodeQL, "High or higher" alerts).
- **Code security** (Settings → Code security):
  - **Dependency graph**: on (GitHub's dependency review needs it; while it is off, `Dependency review` runs `scripts/ci/check-dependencies.ts` and warns).
  - **GitHub Code Security** (paid for a private repository): GitHub's own dependency review and CodeQL need it. Without it, `Dependency review` runs `scripts/ci/check-dependencies.ts` instead and `CodeQL` is skipped. With it (or a public repository), set the repository variable **`CODE_SECURITY`** to `true` (Settings → Secrets and variables → Actions → Variables) so both use GitHub's own checks.
  - **Dependabot alerts** and **Dependabot security updates**: on. Version updates are already configured in `.github/dependabot.yml` (weekly npm and Actions updates); those pull requests go through the same checks.
  - **Secret scanning** and **Push protection**: on, so a push that contains a recognised key is refused before it lands.
  - **Code scanning → CodeQL**: keep "default setup" **off**. `.github/workflows/codeql.yml` is the advanced setup, and the two can't run together.
- **Preview deployments:** `docs/CICD.md`, section 4. Previews get test values only (a separate Supabase project, the PayFast **sandbox** keys, no `META_CAPI_TOKEN`), never production's.
- The site's runtime secrets (PayFast, WhatsApp, Resend, and so on) live in Vercel's environment variables, one set per environment, never in GitHub or in Git.

## Rolling back

`docs/CICD.md`, section 8: the Rollback workflow (or Vercel's Instant Rollback) for the app; migrations are expand-only, so the previous code runs on the newer schema.
