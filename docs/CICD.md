# CI/CD: from pull request to production

Every change reaches production the same way:

```
branch ─▶ pull request ─▶ ci.yml (checks)  ─▶ merge into main ─▶ deploy.yml
          (+ label run-e2e: e2e.yml)                             checks + smoke tests ─▶ backup ─▶ migrate ─▶ deploy ─▶ smoke ─▶ notify
                          Vercel preview
```

- **Pull request** (`.github/workflows/ci.yml` and `security.yml`): lint, type check, unit tests, build,
  migration safety, every migration on a fresh database, the Playwright smoke tests, the API parity
  check, the dependency audit and the secret scan. They use no secret, and they never touch the
  production database. Vercel builds a preview of the branch once its Git integration is connected
  (section 4).
- **The full end-to-end suite** (`.github/workflows/e2e.yml`, about 10 minutes in 3 parallel jobs) is
  **label or manual only**: it runs on a pull request with the label `run-e2e`, or when you start it by
  hand. Nothing schedules it and no deploy waits for it, so section 1, "When to run the full end-to-end
  suite", says which pull requests need the label.
- **Merge into `main`** (`.github/workflows/deploy.yml`, about 9 minutes): the smoke tests run again, on
  a test stack, and so do the quick checks unless the pull request's CI already passed on exactly the
  merged content. Then the production database is backed up (encrypted), the new Supabase migrations
  are applied (after a dry run), the app is deployed to Vercel production, the live site is
  smoke-tested, and you are notified. Each step runs only after the one before it succeeded, so nothing
  deploys if a check, a smoke test or a migration fails.
- **Documentation only** (`*.md` files and `docs/`): the pull request skips `ci.yml` (the secret scan
  still runs), and merging it deploys nothing.
- **Rollback** (`.github/workflows/rollback.yml`, run by hand): Vercel goes back to an earlier
  deployment.

One deploy runs at a time, and a running deploy is never cancelled. There is no approval button,
because merging a reviewed pull request is the approval. GitHub's "required reviewers" for
environments needs GitHub Enterprise on a private repository. There is no staging project:
migrations go to production after their dry run.

**Legend:** **[YOU]** is something you do in a dashboard or on your computer. **[CLAUDE]** is
something Claude Code can run for you. **Verify:** says how to check that a step worked.

> **Accounts:** use only BDH's own GitHub, Vercel, Supabase, Cloudinary and Resend accounts. Nothing
> here may use, link to or copy from another shop's accounts, projects, tokens, keys or database.
> **Secrets** (tokens, keys, passwords, the backup passphrase) are typed only into GitHub or Vercel,
> never into a file, a commit, a chat or a terminal command that stays in your shell history.

---

## 1. What the workflows do

### Pull request into `main`: `ci.yml` and `security.yml`

| Check (job name on GitHub)         | What it does                                                                                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typecheck, lint, unit tests, build | `npm ci`, Prettier on the changed files, the `.env.example` check, `typecheck`, `parity:typecheck`, `lint`, Jest with coverage, `parity:test`, `ci:test`, `build`, a bundle-size warning                     |
| Migration safety                   | `scripts/ci/check-migrations.ts`: applied migrations unchanged, new ones named and ordered right, and no destructive SQL unless labelled (section 7)                                                         |
| Migrations and database tests      | A fresh local Supabase database: every migration, then the pgTAP suite (RLS, grants, functions) and `supabase db lint`                                                                                       |
| Smoke tests and API parity         | On a local stack: the Playwright `@smoke` tests (`e2e/smoke.spec.ts`), then the API parity check against the Rails golden master                                                                             |
| Dependency audit and secret scan   | In `security.yml`, so that it runs on documentation-only pull requests too: `npm audit --omit=dev --audit-level=high` (plus an advisory audit of the development tools), and gitleaks over the whole history |

These are the five checks branch protection requires (section 3.12). Two more workflows run beside them, `codeql.yml` (CodeQL) and `dependency-review.yml`; `docs/CI.md` has the details of every check and how to require those two as well.

### The full end-to-end suite: `e2e.yml`

One job, "Full end-to-end tests", split into 3 shards that run at the same time. Each shard starts a
local stack of its own (the tests share one database, so they can't run side by side on one stack) and
runs a third of every Playwright test except `@smoke`
(`npx playwright test --grep-invert @smoke --shard=1/3`). Shard 2 also makes the advisory Lighthouse run.
Reports and failure traces are in the artifacts `e2e-full-reports-1` to `-3`.

It is **label or manual only**:

| Trigger                                       | Runs the suite                                                                                                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A pull request into `main` labelled `run-e2e` | When the label is added, and again on each push while it is there (a new push cancels the run before it). Without the label the job shows as skipped and costs nothing. |
| By hand                                       | Actions → **Full end-to-end** → **Run workflow**, on any branch                                                                                                         |

Don't make "Full end-to-end tests" a required check in the ruleset: GitHub counts a skipped required
check as passed, so it would prove nothing.

### When to run the full end-to-end suite

> **Add the label `run-e2e` to every pull request that touches any of these:**
>
> - checkout
> - payments
> - admin
> - migrations
> - Leopards
> - orders
>
> Merge it only once all three "Full end-to-end tests" jobs are green. Nothing else will run this suite
> for you: there is no nightly run, and the deploy runs only the smoke tests. A bug the smoke tests don't
> cover goes live with the merge.

Add the label on the pull request's page (**Labels** → `run-e2e`), or from a checkout with
`gh api "repos/{owner}/{repo}/issues/<number>/labels" -f "labels[]=run-e2e"`. When in doubt, add it: a run
takes about 10 minutes. Leave it on while you keep pushing, so that the last commit is the one that was
tested. A flaky test: **Re-run failed jobs**, which repeats only the shard that failed.

### Checks that already passed

A merge often puts exactly the files on `main` that the pull request's CI has just tested. `deploy.yml`
then skips its quick checks (type check, lint, unit tests, build) instead of repeating them.
`scripts/ci/already-passed.ts` asks GitHub, with the run's own read-only token, and all three must hold:

1. The branch was up to date with `main` when it was merged.
2. The merge commit holds exactly the branch's files.
3. `ci.yml` succeeded on the branch's last commit.

Anything else, or no answer from GitHub, means the checks run. The smoke tests are never skipped: they
run on every deploy.

### Minutes

December 2026 as it was, with the full suite in every deploy, and the same month with today's workflows.
These are job minutes (all jobs added up). GitHub bills them only for a private repository, with each job
rounded up.

| Workflow                     | Runs in December | Before    | Today (estimate) |
| ---------------------------- | ---------------- | --------- | ---------------- |
| `deploy.yml`                 | 19 merges        | 588       | about 136        |
| `ci.yml` with `security.yml` | 31               | 327       | about 298        |
| `e2e.yml`, by label          | 11               | 204       | about 243        |
| `e2e.yml`, nightly           | 30               | 6         | none             |
| **Total**                    |                  | **1,125** | **about 677**    |

- **A deploy** takes about 9 minutes instead of about 28.
- **A labelled run** takes about 10 minutes instead of about 22. It uses about 27 job minutes instead of
  22, because each shard repeats the set-up (npm ci, Supabase, the production build).

### Merge into `main`: `deploy.yml`

| Job                                | What it does                                                                                                                                                                                                                                                                                        | Stops the run when                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Typecheck, lint, unit tests, build | Runs the quick checks again, unless the pull request's CI passed on exactly this content (section 1, "Checks that already passed")                                                                                                                                                                  | any check fails                                           |
| Smoke tests on a test stack        | On every deploy: the Playwright `@smoke` tests (`e2e/smoke.spec.ts`) on a local stack with every outside service mocked: home, products, checkout with its delivery step, a cash on delivery order, PayFast's sandbox, the admin's login and a new product                                          | a smoke test fails                                        |
| Back up the production database    | Links the Supabase project. Writes the applied migrations ("version before") to the run summary. Dumps the schema and all data, including logins (`supabase db dump`). Encrypts the dump with AES-256 and `BACKUP_PASSPHRASE`, then uploads it as the artifact `db-backup-<run id>` (kept 14 days). | a secret is missing, or the dump fails                    |
| Apply database migrations          | `supabase db push --dry-run`, with its list in the summary, then `supabase db push`. Deploys edge functions too once `supabase/functions/` has any (it has none today).                                                                                                                             | a migration fails (nothing is deployed)                   |
| Deploy to Vercel production        | `vercel pull`, then `vercel build --prod`, then `vercel deploy --prebuilt --prod --skip-domain`, then `vercel promote`. The site switches only at the promote step.                                                                                                                                 | the build or the promote fails                            |
| Smoke-test production              | `scripts/ci/smoke.ts $SITE_URL`: home page (on that address itself, not one it redirects to), `/api/health`, `/admin/login`, `robots.txt`, `sitemap.xml`, the first product, category and brand page, and the security headers. On failure it writes the rollback steps into the summary.           | any check fails                                           |
| Notify                             | Always runs. On failure it opens or updates the GitHub issue "Production deploy failed" and emails you. On success it emails you and closes that issue.                                                                                                                                             | it fails itself when the deploy failed, so the run is red |

---

## 2. What you need to have ready

**Non-secret values.** You can tell these to Claude; they go into GitHub variables or the docs:

| Value                               | Example                                                          | Used as                                                                |
| ----------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| The shop's address                  | `https://www.bharawandihatti.com`                                | GitHub variable `SITE_URL`; must equal Vercel's `NEXT_PUBLIC_SITE_URL` |
| Your notification email             | `<FILL: you@…>`                                                  | GitHub variable `NOTIFY_EMAIL_TO`                                      |
| The sender for deploy emails        | `BDH Deploys <deploys@<FILL: domain verified in Resend>>`        | GitHub variable `NOTIFY_EMAIL_FROM`                                    |
| Supabase project ref                | the 20 letters in `https://supabase.com/dashboard/project/<ref>` | GitHub secret `SUPABASE_PROJECT_ID`                                    |
| Vercel team (org) ID and project ID | `team_…` / `prj_…`                                               | GitHub secrets `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`                    |
| Cloudinary cloud name and folder    | `<FILL: cloud name>`, `bdh/production`                           | Vercel env `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_FOLDER`                |

**Secrets.** Create them yourself and type them only into GitHub or Vercel:

| Secret                                                            | Created in                               | Stored in                                   |
| ----------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------- |
| `VERCEL_TOKEN`                                                    | Vercel → Account Settings → Tokens       | GitHub secret                               |
| `SUPABASE_ACCESS_TOKEN`                                           | Supabase → Account → Access Tokens       | GitHub secret                               |
| `SUPABASE_DB_PASSWORD`                                            | set when the Supabase project is created | GitHub secret, and your password manager    |
| `BACKUP_PASSPHRASE`                                               | generated on your computer (3.9)         | GitHub secret, and your password manager    |
| `RESEND_API_KEY` (for deploy emails)                              | Resend → API Keys (sending access only)  | GitHub secret                               |
| The app's own keys (`SUPABASE_SECRET_KEY`, Cloudinary, Resend, …) | each service                             | Vercel → Environment Variables (Production) |

---

## 3. One-time setup, in order

### 3.1 Supabase project **[YOU]**

1. Go to supabase.com and sign in with **BDH's** account. Open the **BDH** organization.
2. Click **New project**: name `bdh`, a strong database password (save it in your password manager), region **South Asia (Mumbai) `ap-south-1`**.
3. Wait until the project is ready. Don't create tables by hand: the first deploy applies every migration.

**Verify:** the project's home page shows "Healthy".

### 3.2 Supabase access token **[YOU]**

1. Open supabase.com/dashboard/account/tokens and click **Generate new token**. Name it `bdh-github-deploy` and give it an expiry date (90 days is a good default).
2. Copy it straight into GitHub (3.10) as `SUPABASE_ACCESS_TOKEN`.

A Supabase token can do everything the account that made it can do. Supabase has no narrower
tokens, so make it with an account that belongs only to the BDH organization.

**Verify:** the token is listed with its expiry date.

### 3.3 Supabase project ref **[YOU]**

Project → **Project Settings → General → Project ID** (the ref, also in the dashboard URL). It goes into GitHub as `SUPABASE_PROJECT_ID`.

### 3.4 Vercel project **[YOU]**

1. Sign in at vercel.com with **BDH's** account and pick the **BDH** team.
2. Click **Add New → Project**, import the GitHub repository `bdh`, and leave the settings as detected:
   - Framework Next.js, root `./`.
   - Install command `npm ci`, build command `npm run build`.
   - Node.js `22.x` (from `package.json` `engines`).
   - The region `bom1` (Mumbai) comes from `vercel.json`.
3. Before the first deploy, add the Production environment variables (3.6).

**Verify:** the project exists. Its Deployments list may be empty: Vercel builds no deployment of `main` by itself (3.7).

### 3.5 Vercel IDs and token **[YOU]**

- **Org ID:**
  - For a team: Team → **Settings → General → Team ID** (`team_…`).
  - For a personal account: **Account Settings → General → Vercel ID**.
- **Project ID:** Project → **Settings → General → Project ID** (`prj_…`).
- **Token:** **Account Settings → Tokens → Create**. Name it `bdh-github-deploy`, set the scope to the **BDH team** only, and set an expiration.

All three go into GitHub as secrets: `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_TOKEN`.

### 3.6 Vercel environment variables (the app's settings) **[YOU]**

Go to Project → **Settings → Environment Variables**. Add each variable with **only "Production"**
ticked. Previews get none of them, so pull-request code never holds production keys.

| Variable                                                                                             | Public?            | Where its value comes from                                                     |
| ---------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SITE_URL`                                                                               | public             | `https://www.bharawandihatti.com`, the same value as GitHub's `SITE_URL`       |
| `SUPABASE_URL`                                                                                       | server-only        | Supabase → Project Settings → Data API → Project URL                           |
| `SUPABASE_PUBLISHABLE_KEY`                                                                           | server-only        | Supabase → Project Settings → API Keys → Publishable key                       |
| `SUPABASE_SECRET_KEY`                                                                                | **secret**         | Supabase → Project Settings → API Keys → Secret keys                           |
| `CLOUDINARY_CLOUD_NAME`                                                                              | server-only        | Cloudinary → Settings → API Keys (section 9)                                   |
| `CLOUDINARY_API_KEY`                                                                                 | server-only        | Cloudinary → Settings → API Keys                                               |
| `CLOUDINARY_API_SECRET`                                                                              | **secret**         | Cloudinary → Settings → API Keys                                               |
| `CLOUDINARY_FOLDER`                                                                                  | server-only        | `bdh/production`                                                               |
| `RESEND_API_KEY`                                                                                     | **secret**         | Resend → API Keys (the app's own key: password reset and contact form)         |
| `EMAIL_FROM`                                                                                         | server-only        | e.g. `Bharawan Di Hatti <no-reply@<FILL: domain>>` on a Resend-verified domain |
| `CONTACT_EMAIL_TO`                                                                                   | server-only        | the shop's inbox for the contact form                                          |
| Optional: `WHATSAPP_*`, `NEXT_PUBLIC_META_PIXEL_ID`, `META_CAPI_TOKEN`, `AUTH_INTERNAL_EMAIL_DOMAIN` | see `.env.example` | see `.env.example`                                                             |

Never put a secret in a `NEXT_PUBLIC_` variable, because those are sent to every browser. The
Supabase secret key stays server-only.

**Verify:** each variable shows only the "Production" badge.

### 3.7 Only the pipeline deploys production **[YOU]** (check)

`vercel.json` already sets `"git": { "deploymentEnabled": { "main": false } }`:

- Vercel's Git integration never deploys `main` by itself.
- It still builds previews of the other branches.
- Production comes only from `deploy.yml`, through the CLI.

In Vercel, check Project → **Settings → Git**:

- **Production Branch** is `main`.
- The repository is connected (for previews).

An optional second guard is **Settings → Git → Ignored Build Step**, set to "Run my Bash script":
`[ "$VERCEL_GIT_COMMIT_REF" = "main" ] && exit 0 || exit 1`. Exit 0 means "skip".

**Verify:** after a merge, Project → Deployments shows exactly one new production deployment, made through the CLI by the pipeline, and no Git-triggered build of `main`.

### 3.8 Resend key for deploy emails **[YOU]**

1. In Resend, open **Domains** and make sure the shop's domain is verified. The deploy emails' sender must be on it.
2. Open **API Keys → Create API Key**. Name it `bdh-deploy-notify`, set the permission to **Sending access**, and set the domain to the shop's domain.
3. Copy it into GitHub (3.10) as `RESEND_API_KEY`.

**Verify:** the key is listed with "Sending access".

### 3.9 Backup passphrase **[YOU]**

On your computer, run `openssl rand -base64 32`. Copy the output into your password manager, then
into GitHub as `BACKUP_PASSPHRASE`.

Without this passphrase no backup can be opened. If you change it later, keep the old one for 14
days, because the backups made before the change still need it.

### 3.10 GitHub secrets and the `production` environment **[YOU]**

1. In GitHub, open the repo → **Settings → Environments → production** (it already exists).
   - Under **Deployment branches and tags**, choose "Selected branches and tags" and add `main`.
   - Don't add required reviewers. There is no approval gate, and on a private repo GitHub only offers them with Enterprise.
2. Under **Environment secrets → Add secret**, add these 8 secrets: `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`,
   `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`, `SUPABASE_DB_PASSWORD`, `BACKUP_PASSPHRASE`,
   `RESEND_API_KEY`.
   - From a terminal, `gh secret set VERCEL_TOKEN --env production` does the same. It asks for the value, so the value never lands in your shell history.
3. If GitHub doesn't offer environment secrets on your plan (GitHub Free with a private repo), add the same 8 as **repository** secrets instead, under Settings → Secrets and variables → Actions. The workflows read them the same way, and `ci.yml` never reads any secret.

**Verify:** Settings → Environments → production lists the 8 secret names, and the values can't be seen.

### 3.11 GitHub variables **[YOU]**

Open **Settings → Secrets and variables → Actions → Variables** and add these **Repository variables**.
They must be repository variables, because `ci.yml` and the smoke test read `SITE_URL` outside the environment.

- `SITE_URL`: `https://www.bharawandihatti.com`, the shop's address, with no trailing slash.
- `NOTIFY_EMAIL_FROM`: the sender for deploy emails.
- `NOTIFY_EMAIL_TO`: your email. For several, separate them with commas.

Delete the variables the old `production.yml` used, if they exist: `SUPABASE_PROJECT_REF`,
`SUPABASE_POOLER_HOST`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`. They are now secrets, or no longer needed.

#### If the shop's address changes

Nothing in the code holds the address, so change it in each of these places. Then run **Actions → Deploy →
Run workflow**, because the address is built into the pages.

| Where                                                           | What                                   | Used by                                                                                                                                                                    |
| --------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub → Settings → Secrets and variables → Actions → Variables | `SITE_URL`                             | the smoke test and the deploy emails                                                                                                                                       |
| Vercel → the project → Settings → Environment Variables         | `NEXT_PUBLIC_SITE_URL` (Production)    | canonical links, the sitemap, `robots.txt`, password-reset emails, PayFast's return and notification addresses                                                             |
| Vercel → the project → Settings → Domains                       | the main domain                        | every other domain of the shop redirects to it                                                                                                                             |
| Supabase → SQL Editor                                           | the Vault secret `bdh_site_url`        | the 30-minute courier sync and push receipts: `select vault.update_secret((select id from vault.secrets where name = 'bdh_site_url'), 'https://www.bharawandihatti.com');` |
| Supabase → Authentication → URL Configuration                   | Site URL and Redirect URLs             | links made by Supabase itself; the shop makes its own, so nothing waits for this one                                                                                       |
| Meta → the app → WhatsApp → Configuration                       | the callback URL                       | WhatsApp's Confirm button (`docs/WHATSAPP.md`)                                                                                                                             |
| PayFast                                                         | the addresses registered there, if any | `docs/PAYFAST_REQUIREMENTS.md`, section d                                                                                                                                  |

Use the address that answers itself, not one that redirects. Here that is `www`: the bare domain
`bharawandihatti.com` only redirects to it, and the smoke test's "Site address" check fails on it.

### 3.12 Branch protection on `main` **[YOU]**

Go to **Settings → Rules → Rulesets → New ruleset → New branch ruleset**:

- Name `main`, enforcement **Active**, target **Include default branch**.
- Turn on:
  - **Restrict deletions**.
  - **Block force pushes**.
  - **Require a pull request before merging** (required approvals 0 if you work alone; GitHub doesn't let you approve your own pull request).
  - **Require status checks to pass** with **Require branches to be up to date before merging**. Add the five checks from section 1: "Typecheck, lint, unit tests, build", "Migration safety", "Migrations and database tests", "Smoke tests and API parity", "Dependency audit and secret scan". (Before the full suite moved to `e2e.yml` the fourth was "End-to-end and API parity": remove that one from an existing ruleset, or every pull request waits for it.) Don't add "Full end-to-end tests" (section 1).
- **Documentation-only pull requests:** `ci.yml` skips them, so its four required checks never report and the merge button stays blocked. Either add yourself to the bypass list as **For pull requests only** and use that for these pull requests alone, or leave the bypass list empty and change a code file in the same pull request.

GitHub only lists a check here once it has run, so open your first pull request (section 6) and
then come back to add them.

On GitHub Free, private repositories can't enforce rulesets. GitHub Pro (personal) or Team can, or a
public repository.

**Verify:** a `git push origin main` from your computer is refused, and an open pull request shows the five required checks.

### 3.13 GitHub Actions settings and notifications **[YOU]**

- **Settings → Actions → General:**
  - Under Fork pull request workflows, choose "Require approval for all external contributors".
  - Under Workflow permissions, choose "Read repository contents and packages permissions". The deploy's notify job asks for `issues: write` itself.
- **Settings → General → Pull Requests:** turn on "Automatically delete head branches".
- **Your GitHub notifications:** Settings → Notifications → Actions → "Only notify for failed workflows" (email). **Watch** the repository (at least Issues) so the "Production deploy failed" issue reaches you.
- **Labels** (Issues → Labels → New label): `run-e2e` (runs the full end-to-end suite on a pull request; section 1 says which ones need it) and, optionally, `allow-destructive-migration`.

### 3.14 Vercel CI (optional) **[YOU]**

Vercel CI (beta) runs the quick checks again on Vercel's machines on every push (`docs/CI.md`, "Vercel CI"). It is switched on per repository at team level, from a checkout of this repository: `vercel ci enable --scope <team>` (Vercel CLI 64.3.1 or later), and off with `vercel ci disable --scope <team>`. It replaces no required check, so the pipeline works without it.

---

## 4. Vercel previews for pull requests

Once the repository is connected (3.4), Vercel builds a preview for each pull-request branch and
posts its link on the pull request.

- Previews have **no database keys**, by design: there is no staging project. Pages that read the
  catalogue show errors in a preview. Use the preview for looks and static pages, and the pull
  request's smoke tests (or the full suite, with the label `run-e2e`) for behaviour.
- Previews are never indexed (`lib/site.ts`).
- Keep **Deployment Protection → Vercel Authentication** on, so only your team can open them.

---

## 5. The first deployment **[YOU]**

1. Sections 3.1 to 3.11 are done.
2. Push the branch that brings these workflows and open its pull request (section 6, step 1). Wait for the 5 checks, then merge.
3. **Deploy** runs:
   - checks, and the smoke tests on a test stack;
   - backup (the database is still empty);
   - migrate (every migration in `supabase/migrations/`);
   - deploy;
   - smoke (product, category and brand pages are "skipped" until the shop has some);
   - notify (an email).
4. Create the first admin from your computer **[YOU]**.
   - Put `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `.env.production.local`. Git ignores that file.
   - Then run, typing the password at the prompt instead of on the command line:
     ```bash
     read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD
     npm run admin:create:production -- --username <FILL: username> --email <FILL: email> --role super_admin
     unset ADMIN_PASSWORD
     ```

**Verify:**

- Actions → Deploy is green.
- Its summary shows the migrations, the backup and "Live".
- `https://<site>/api/health` answers `ok`.
- You can log in at `/admin/login`.

---

## 6. Test the pipeline safely, in this order (after you push)

1. **Pull request first.** Push `ci/auto-deploy` and open a pull request into `main`. Only the checks run (`ci.yml`, `security.yml`, `codeql.yml` and `dependency-review.yml`).
   - All five checks should go green. The "Migration safety" log says "Migration safety: OK".
   - Optional proof that the guard works:
     1. Open a **draft** pull request from a test branch whose new migration is `drop table public.revenues;`.
     2. "Migration safety" fails on that line.
     3. Add the label `allow-destructive-migration` and click **Re-run failed jobs**. It passes with warnings.
     4. Close that pull request **without merging** and delete its branch.
2. **Then a harmless merge.** Make a small change that alters no behaviour (a wording fix in a code comment; a document alone deploys nothing), in a pull request. Merge it once the checks are green, then watch **Actions → Deploy**. Check:
   - **Summary:** "Database before", "Migrations to apply" (none), "Database after", the backup line, and "Live: https://…".
   - **Artifacts:** `db-backup-<run id>`.
   - **Email:** "BDH production deploy succeeded".
   - **The site:** it works.
3. **Then one deliberate rollback.**
   1. Open **Actions → Rollback → Run workflow**, choose branch `main`, leave target empty, and give the reason "pipeline test".
   2. The site goes back to the deployment before step 2. The smoke test passes, and the email says "rollback succeeded".
   3. To go forward again, open **Actions → Deploy → Run workflow** on `main`, or make the next merge. Its promote step puts the newest deployment back live and ends the rollback.
4. **Optional: open a backup** (section 8.2) to make sure the passphrase you saved works.

**These can only be checked on GitHub:**

- the secrets and environment;
- `supabase link` and `db push` against the real project;
- the Vercel token, with `vercel pull/build/deploy/promote/rollback`;
- the uploaded backup artifact;
- the failure issue and the Resend email;
- branch protection.

`act` can't stand in for them, because they all need the real accounts.

---

## 7. Migration safety

The database changes **before** the new app goes live, and a rollback brings back the old app on
the new schema. So every migration must work with the app that is live now:

| Do                                                                                       | Don't (in the same release)                                            |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Add a table or a nullable column, or one with a default                                  | Drop or rename a table or a column the live app uses                   |
| Add a column, ship code that uses it, and remove the old one in a **later** pull request | `TRUNCATE`, or `DELETE` without `WHERE`                                |
| Write a new migration to change an earlier one                                           | Edit, delete or rename a migration that is already on `main` (applied) |
| Name it `<YYYYMMDDHHMMSS>_<what>.sql`, later than the newest on `main`                   | Give it an older timestamp (`supabase db push` refuses it)             |

The "Migration safety" check enforces this on every pull request. Comments and quoted text are ignored.

If a destructive change really must ship, for example removing a column that no released code reads
any more:

1. Make sure the live app no longer uses it.
2. Add the label `allow-destructive-migration` to the pull request.
3. Re-run the failed job.

The label is your explicit approval, and the warnings stay in the log.

**[CLAUDE]** can run the check locally: `npm run ci:test`, and
`node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/ci/check-migrations.ts --base origin/main`.

---

## 8. Rollback

### 8.1 The app (instant)

Use any one of these:

- **GitHub:** Actions → **Rollback** → Run workflow (on `main`). Leave target empty for the previous production deployment, or paste a deployment address (`https://….vercel.app`) or ID (`dpl_…`).
- **Vercel:** Project → Deployments → the last good one → **⋯ → Instant Rollback**.
- **CLI [YOU]:** `vercel rollback <deployment>` (logged in as BDH's Vercel account).

The next deploy from `main` goes live as usual: it promotes its own deployment, which ends the rollback.

A deployment built before the shop's address changed (3.11) still names the old address in its pages. After
going back to it, the smoke test fails on `robots.txt` and the sitemap even when the shop works.

### 8.2 The database

1. **Fix forward (the usual way).** Write a new migration that repairs the problem, open a pull request and merge it. Migrations are additive, so the rolled-back app keeps working meanwhile.
2. **Restore a backup** (only when data was damaged).
   1. **[YOU]** Open the deploy run → **Artifacts** → download `db-backup-<run id>` and unzip it. You get `bdh-db-<time>-<commit>.tar.gz.enc`.
   2. **[YOU]** Decrypt it. The commands ask for `BACKUP_PASSPHRASE`:
      ```bash
      openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in bdh-db-<time>-<commit>.tar.gz.enc -out backup.tar.gz
      mkdir backup && tar -xzf backup.tar.gz -C backup   # schema.sql, data.sql, migrations-before.txt
      ```
   3. **Safest:** restore into a **new** Supabase project, check it, and only then point Vercel's `SUPABASE_*` variables at it.
      1. **[YOU]** Create the new project.
      2. **[CLAUDE]** Check out the commit whose migrations match `migrations-before.txt` and run `supabase link` and `supabase db push` against the new project.
      3. **[YOU]** Load the data. The connection string is in Supabase → Connect → Session pooler:
         `psql "<connection string>" --single-transaction -v ON_ERROR_STOP=1 -f backup/data.sql`
   4. **Restoring into the live project** overwrites newer orders. Prefer Supabase's own restore: Database → Backups (daily backups on the Pro plan, point-in-time recovery as an add-on).
   5. Delete the decrypted files when you're done. They hold customer data.
3. **Cloudinary pictures are not in the database backup.** The database stores only their addresses. Pictures are deleted from Cloudinary only after a product or category stops using them, and archived products keep theirs. For a full copy, use Cloudinary's backup option (Settings → Backup) or export the `bdh/production` folder.

---

## 9. Images (Cloudinary): how they work and what you provide

**Uploading:**

- Product and category pictures are uploaded **by the server** with the API key and secret (`lib/server/cloudinary.ts`). They are signed uploads, so **no upload preset** is needed.
- Pictures go to the folder `CLOUDINARY_FOLDER` (default `bdh/production`) under random names.
- The database keeps each picture's address and its Cloudinary ID:
  - `products.image_file_url` and `image_file_public_id`
  - `categories.image_url` and `image_public_id`
- Uploads are checked first: JPEG, PNG, GIF or WebP, at most 4 MB.
- The product workbook can also import a picture from a link. Cloudinary fetches the link itself.

**Serving:**

- Pages load the picture from `https://res.cloudinary.com/<cloud name>/image/upload/…`, with Cloudinary resizing it (`f_auto,q_auto,c_limit,w_…`, `lib/images.ts`).
- `next.config.mjs` sets `images.unoptimized: true` and uses no `next/image` remote images, so no `remotePatterns` or domains are needed. A "hostname is not configured" error can't happen.
- The Content-Security-Policy allows images from any `https:` host.
- The service worker (`public/sw.js`) may fetch `https://res.cloudinary.com` to cache pictures.

**Variables** (Vercel, Production only):

- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, or instead the single `CLOUDINARY_URL` (`cloudinary://<api key>:<api secret>@<cloud name>`).
- `CLOUDINARY_FOLDER` = `bdh/production`.
- None of them reaches the browser.

**What you must provide:**

- A Cloudinary account that is **BDH's own**.
- Its **cloud name** and the folder name. Neither is secret: you can tell them to Claude.
- The **API key and API secret**, typed only into Vercel (3.6).
- The pipeline itself needs no Cloudinary access.

---

## 10. Notifications

- **The GitHub status** on the commit and the pull request: green or red, always.
- **The run summary:**
  - the migrations before and after;
  - the dry run;
  - the backup file;
  - the live deployment;
  - the smoke-test table;
  - the rollback steps on failure.
- **The GitHub issue "Production deploy failed"** (label `deploy-failure`):
  - Opened on the first failure, with the failed job, the run link and the rollback steps.
  - Each later failure adds a comment.
  - The next successful deploy closes it.
  - GitHub emails it to the repository's watchers.
- **The email through Resend** on every production deploy and rollback, failed or succeeded.
  - It needs `RESEND_API_KEY`, `NOTIFY_EMAIL_FROM` and `NOTIFY_EMAIL_TO`.
  - Without them the run only warns. A failed email never fails a deploy.
  - It never contains a secret.

---

## 11. Security

- **Secrets:**
  - Tokens and passwords live only in GitHub secrets and Vercel environment variables. GitHub masks them in logs, and the workflows never print them.
  - The pull-request workflows use no secret at all, so pull requests, including ones from forks, can't reach production or read a key.
  - Production jobs run only on `main` (the `production` environment's branch rule, and `if: github.ref == 'refs/heads/main'`).
- **Workflows:**
  - The token is `contents: read` everywhere. Only the label check (`pull-requests: read`), the deploy's quick checks (`actions: read`, to find the pull request's CI run) and the notify jobs (`issues: write`) get more.
  - Checkouts don't keep credentials (`persist-credentials: false`).
  - Third-party actions are pinned to commit SHAs, and the gitleaks image is pinned by digest. Dependabot (`.github/dependabot.yml`) proposes updates as pull requests.
- **The app:** the Supabase secret key is server-only and never a `NEXT_PUBLIC_` variable.
- **Backups:** they are encrypted before they leave the runner, and kept for 14 days only.
- **Rotating a credential:** make the new one, replace the GitHub secret or Vercel variable, then revoke the old one.

  | Credential                                            | Where to rotate                                         | Then                                                           |
  | ----------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------------------- |
  | `VERCEL_TOKEN`                                        | Vercel → Account Settings → Tokens                      | update the GitHub secret                                       |
  | `SUPABASE_ACCESS_TOKEN`                               | Supabase → Account → Access Tokens                      | update the GitHub secret                                       |
  | `SUPABASE_DB_PASSWORD`                                | Supabase → Project Settings → Database → Reset password | update the GitHub secret (the app doesn't use it)              |
  | `BACKUP_PASSPHRASE`                                   | your computer (3.9)                                     | update the GitHub secret, and keep the old one 14 days         |
  | `RESEND_API_KEY` (deploy emails)                      | Resend → API Keys                                       | update the GitHub secret                                       |
  | App keys (`SUPABASE_SECRET_KEY`, Cloudinary, Resend…) | each service                                            | update Vercel, then redeploy (Actions → Deploy → Run workflow) |

---

## 12. Troubleshooting (things that only show up on GitHub)

| Symptom                                                                | Cause and fix                                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Missing GitHub secrets (environment "production"): …"                 | Add the named secrets (3.10).                                                                                                                                                                                   |
| `supabase link` fails                                                  | Wrong `SUPABASE_PROJECT_ID`, an expired `SUPABASE_ACCESS_TOKEN`, or a wrong `SUPABASE_DB_PASSWORD`. Check all three.                                                                                            |
| "Remote migration versions not found in local migrations directory"    | The production database has migrations that `main` doesn't have: something was applied outside the pipeline, or a file was removed. Don't "repair" blindly. Find out which and ask before changing the history. |
| "Found local migration files to be inserted before the last migration" | A migration's timestamp is older than the newest one applied. "Migration safety" stops this on pull requests: rename the new file with a later timestamp.                                                       |
| A migration fails                                                      | Nothing was deployed, and the site stays as it was. Read the error in "Apply database migrations" and fix forward in a new pull request.                                                                        |
| `vercel pull` says "Project not found"                                 | `VERCEL_ORG_ID` or `VERCEL_PROJECT_ID` is wrong, or the token isn't scoped to the BDH team.                                                                                                                     |
| The build fails in "Deploy to Vercel production"                       | A Production variable is missing in Vercel (3.6), or the code fails `npm run build`. Production stays on the previous deployment.                                                                               |
| The smoke test fails on `robots.txt` or the sitemap                    | Vercel's `NEXT_PUBLIC_SITE_URL` and GitHub's `SITE_URL` differ. Make them equal and redeploy.                                                                                                                   |
| The smoke test fails on "Site address"                                 | `SITE_URL` only redirects, for example the bare domain to `www`. Use the address it ends on, in GitHub's `SITE_URL` and in Vercel's `NEXT_PUBLIC_SITE_URL`, and redeploy (3.11).                                |
| The smoke test fails on a page                                         | Roll back (8.1), then look at Vercel → Logs.                                                                                                                                                                    |
| "No deploy email sent"                                                 | `RESEND_API_KEY`, `NOTIFY_EMAIL_FROM` or `NOTIFY_EMAIL_TO` is missing, or the sender's domain isn't verified in Resend.                                                                                         |
| The ruleset can't find the checks                                      | Run one pull request first (3.12).                                                                                                                                                                              |
| Two deploys queued                                                     | That's expected: they run one after the other (`concurrency: production`).                                                                                                                                      |
| "Smoke tests on a test stack" fails in a Deploy run                    | Nothing was deployed. Open the job and its artifact `smoke-test-reports`. A flaky test: **Re-run failed jobs**. A real failure: fix it in a pull request.                                                       |
| A merge started no Deploy run                                          | It changed only documentation (`*.md`, `docs/`), which is never deployed. To deploy `main` anyway: Actions → Deploy → **Run workflow**.                                                                         |
| A documentation-only pull request waits for required checks            | `ci.yml` skips it, so those checks never report. See the note in 3.12.                                                                                                                                          |
| Pull requests wait for "End-to-end and API parity"                     | The ruleset still requires the old check name. Replace it with "Smoke tests and API parity" (3.12).                                                                                                             |

---

## 13. Your steps, in order (checklist)

1. [ ] Supabase project `bdh` in the BDH organization, Mumbai, with the password saved (3.1).
2. [ ] Supabase access token `bdh-github-deploy` with an expiry (3.2), and the project ref noted (3.3).
3. [ ] Vercel project imported in the BDH team (3.4), and the team ID, project ID and token `bdh-github-deploy` (3.5).
4. [ ] Vercel Production environment variables (3.6), including Cloudinary (section 9).
5. [ ] Vercel Git settings checked, with production auto-deploy off through `vercel.json` (3.7).
6. [ ] Resend domain verified, and the sending key `bdh-deploy-notify` (3.8).
7. [ ] Backup passphrase generated and saved (3.9).
8. [ ] GitHub environment `production`, limited to `main`, with the 8 secrets (3.10).
9. [ ] GitHub repository variables `SITE_URL`, `NOTIFY_EMAIL_FROM` and `NOTIFY_EMAIL_TO`, with the old variables removed (3.11).
10. [ ] Actions settings and notifications (3.13), and optionally Vercel CI for the repository (3.14).
11. [ ] Push `ci/auto-deploy` and open its pull request, then add the ruleset with the five checks (3.12, section 6 step 1).
12. [ ] Merge, watch the first deploy, then create the first admin (section 5).
13. [ ] A harmless merge, then one deliberate rollback, then go forward again (section 6, steps 2 and 3).
