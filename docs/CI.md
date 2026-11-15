# Pre-merge checks (CI)

Every pull request into `main` runs the checks below. Every push to `main` runs them again: a push is
usually the merge of a pull request. A change can reach production only through a pull request whose
checks passed. Production then deploys from `main` through `.github/workflows/production.yml`, which
runs its own checks, then the migrations, then Vercel.

The stack the checks are built for:

- Next.js 16 with TypeScript and an in-process backend.
- Supabase (Postgres) with SQL migrations and pgTAP tests.
- Playwright for browser tests.
- Hosting on Vercel, deployed only by `production.yml` (`vercel.json` turns Vercel's own Git builds off).

No check uses a production secret:

- The database and browser tests run on a local Supabase stack inside the runner.
- Cloudinary, Resend, openrouteservice, Google Places, WhatsApp and PayFast are mocked by the test stack (`scripts/parity/`).
- Every key the tests use is a fake test value.
- Each workflow token can only read the code. CodeQL may also write its findings to code scanning.

## The workflows and their jobs

| Workflow / job (the status check's name)                  | What it runs                                                                                                                                                                                                                            | Fails when                                                                                                                                                                                   |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CI / Format, lint, typecheck, unit tests, build**       | `npm ci` (locked versions, npm cache); Prettier on the changed files; ESLint; `tsc` (app and scripts); Jest with coverage (summary on the run's page, report as an artifact); the parity harness's own tests; `next build`; bundle size | The lockfile is out of date, a changed file is unformatted, a lint **error** (warnings are reported only), a type error, a failing unit test, or a broken build. The bundle size only warns. |
| **CI / Environment variables and legacy references**      | `scripts/ci/check-env.ts`                                                                                                                                                                                                               | The code reads a variable that `.env.example` doesn't document, `.env.example` documents one nothing reads, or a tracked file names the old shop, its URLs or its keys.                      |
| **CI / Migrations and database tests**                    | `supabase db reset` on a fresh empty database (every migration in order, then the seed), `supabase test db` (pgTAP), `supabase db lint --level error`                                                                                   | A migration fails to apply, a database test fails, or a SQL function doesn't compile against the schema.                                                                                     |
| **CI / End-to-end (smoke first), API parity, Lighthouse** | The test stack (production build plus mocks); Playwright `@smoke` (`e2e/smoke.spec.ts`), then the full suite; the API parity check against the Rails golden master; Lighthouse                                                          | A smoke or end-to-end test fails, or the API's responses differ from the golden master. Lighthouse only reports.                                                                             |
| **CI / Dependency audit and secret scan**                 | `npm audit --omit=dev --audit-level=high` (plus a full audit, advisory); gitleaks over the whole Git history                                                                                                                            | A High or Critical advisory in a shipped dependency, or a committed secret.                                                                                                                  |
| **CodeQL / CodeQL (javascript-typescript)**               | GitHub CodeQL with the `security-extended` queries; also every Monday                                                                                                                                                                   | A new code-scanning alert, if you require it (below).                                                                                                                                        |
| **Dependency review / Dependency review**                 | `actions/dependency-review-action` on the pull request's changed dependencies                                                                                                                                                           | A newly added dependency with a High or Critical vulnerability, or a GPL/AGPL license.                                                                                                       |

Details per check:

- **Formatting.** The code predates Prettier, so only files a change touches are checked. A file gets formatted the first time a change edits it: `npx prettier --write <file>`. `.prettierrc.json` follows the existing style (single quotes, wide lines), and `.prettierignore` skips generated files, the golden master and SQL.
- **Coverage** is measured over `lib/` (the shared and server code the unit tests are for) and reported. No threshold is enforced yet, so a coverage drop never blocks a merge; add `coverageThreshold` to `jest.config.js` once you want one.
- **Smoke tests** cover:
  - the home page;
  - brand and category browsing;
  - a product page;
  - add to cart;
  - checkout with cash on delivery, and with PayFast through the sandbox mock;
  - admin login and adding a product as admin.

  They run first, so a broken core path fails in minutes.

- **Lighthouse** scores performance, accessibility, best practices and SEO on `/`, `/products`, a category, `/brands` and a product page (`lighthouserc.json`). The reports are in the run's artifacts. Scores below the targets are warnings.
- **Bundle size**: the gzipped browser JavaScript, against a budget of 1100 kB in total and 250 kB per file (`BUNDLE_BUDGET_KB`, `BUNDLE_FILE_BUDGET_KB`). Going over shows a warning on the run.
- **Secret scan**: gitleaks reads every commit of every branch. A finding that is not a real secret (a fake value in a test) is marked on its line with `// gitleaks:allow`. If it is already in history, add its fingerprint (from `gitleaks git --verbose`) to `.gitleaksignore` with a comment. A real secret is never ignored: rotate it at its provider first, then remove it from history.

## Run the checks locally

```bash
npm ci
bash scripts/ci/format-check.sh origin/main      # or: npx prettier --check <files>
npm run lint && npm run typecheck && npm run parity:typecheck
npm run test:coverage && npm run parity:test
npm run build && node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/bundle-size.ts
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/check-env.ts
supabase start && npm run db:reset && supabase test db && supabase db lint --level error
PARITY_NEXT_PORT=3100 npm run parity:serve        # in another terminal:
E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test --grep @smoke
E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test --grep-invert @smoke
npx @lhci/cli@0.14.0 autorun --config=lighthouserc.json   # with the test stack still running
npm audit --omit=dev --audit-level=high
```

`./run-tests.sh` (the pre-commit hook) runs the fast subset. To run the workflows themselves locally, use
[`act`](https://github.com/nektos/act) (needs Docker): `act pull_request -j checks`. The `database` and
`e2e` jobs start Docker containers of their own, which `act` handles poorly. Run those two with the
commands above.

## What you set up on GitHub

Nothing below can be done from the repository's files. It needs the repository's admin, in the GitHub web UI.

### 1. Protect `main` (Settings → Rules → Rulesets → New branch ruleset)

- Target: the default branch (`main`). Enforcement: **Active**. Bypass list: **empty**, so admins are bound too.
- **Restrict deletions** and **Block force pushes**.
- **Require a pull request before merging**:
  - required approvals: 1 if someone else reviews, otherwise 0;
  - dismiss stale approvals on new commits;
  - require conversation resolution.
- **Require status checks to pass**, with "Require branches to be up to date" on. Add these checks; each appears once it has run on a pull request:
  - `Format, lint, typecheck, unit tests, build`
  - `Environment variables and legacy references`
  - `Migrations and database tests`
  - `End-to-end (smoke first), API parity, Lighthouse`
  - `Dependency audit and secret scan`
  - `CodeQL (javascript-typescript)`
  - `Dependency review`
- **Require code scanning results**: CodeQL, "High or higher" alerts. Optional, but recommended once the first scan is clean.
- Direct pushes to `main` are then refused. Every change goes through a pull request.

The older "Branch protection rules" page works too: protect `main` with the same settings, and turn on
"Do not allow bypassing the above settings".

### 2. Code security (Settings → Code security)

- **Dependency graph**: on (dependency review needs it).
- **Dependabot alerts** and **Dependabot security updates**: on. Version updates are already configured in `.github/dependabot.yml` (weekly npm and Actions updates); those pull requests go through the same checks.
- **Secret scanning** and **Push protection**: on, so a push that contains a recognised key is refused before it lands.
- **Code scanning → CodeQL**: keep "default setup" **off**. `.github/workflows/codeql.yml` is the advanced setup, and the two can't run together.

### 3. Approval before production (Settings → Environments → `production`)

`production.yml` runs its migrate and deploy jobs in the `production` environment, which holds the
production credentials. In that environment:

- **Required reviewers**: add yourself. Each production run then waits on the Actions page until it is approved. Nothing reaches the live database or site without a click.
- **Deployment branches**: "Selected branches", only `main`.
- Optionally, **Wait timer** (for example 5 minutes), to cancel a deploy you didn't mean.

### 4. Preview deployments per pull request (optional)

Vercel builds nothing by itself today: `vercel.json` has `"git": { "deploymentEnabled": false }`. To get a
preview URL on every pull request:

1. In Vercel → Settings → Environment Variables → **Preview**, set test values only:
   - a **separate** Supabase project (or a Supabase branch), never production's;
   - the PayFast **sandbox** keys;
   - no `META_CAPI_TOKEN`;
   - `CLOUDINARY_FOLDER=bdh/preview`.
     Preview deployments are `noindex` already (`lib/site.ts`).
2. Change `vercel.json` to `"git": { "deploymentEnabled": { "main": false } }`. Branches then get previews, and `main` still deploys only through `production.yml`. Vercel's GitHub app comments the preview URL on the pull request.
3. Keep Vercel's **Deployment Protection** (Vercel Authentication) on for previews.

Do not turn previews on before step 1. Without a separate Preview database, a preview would use production's.

### 5. Secrets and variables

- CI needs none: every value it uses is fake and lives in the workflow or `scripts/parity/`.
- `production.yml` reads the `production` environment's secrets (`SUPABASE_DB_PASSWORD`, `VERCEL_TOKEN`) and variables (`SUPABASE_PROJECT_REF`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `SITE_URL`). See `docs/PRODUCTION_DEPLOYMENT_GUIDE.md`, "CI/CD".
- The site's runtime secrets (PayFast, WhatsApp, Resend, and so on) live in Vercel's environment variables, one set per environment, never in GitHub or in Git.

## Rolling back

Revert the merge commit on `main` with a pull request, which goes through these same checks. `production.yml` then deploys the previous code.

- Migrations are expand-only, so the previous code runs on the newer schema.
- In an emergency, Vercel → Deployments → the previous production deployment → **Promote** restores the site at once. The database stays as it is.
