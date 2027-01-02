# BDH deployment setup: the dashboard guide

A click-by-click guide to everything **you** set up in the Supabase, Cloudinary, Resend, Vercel and
GitHub dashboards before BDH's CI/CD pipeline can deploy, and then how to run the first deploy and a
first rollback. The pipeline itself (what each workflow does, migration safety, restoring a backup)
is explained in `docs/CICD.md`. This guide only covers the clicks.

**How to read it**

- Do the steps in order. Each important step ends with a **Check:** line.
- `<FILL: …>` is a value you choose or copy.
- **SECRET: never paste into any chat** marks a value that goes only into the dashboard named
  (GitHub or Vercel) and your password manager. Never put it in a file, a commit, an email, a chat
  (including AI assistants) or a terminal command that stays in your shell history.
- Dashboards change their wording now and then. If a button is named slightly differently, look for
  the closest match in the same place.

---

## 0. Before you start

1. **Use BDH's own accounts only:** GitHub (the repository `bdh`), Supabase, Cloudinary, Resend and
   Vercel. Never use, link or copy anything (accounts, projects, keys, databases) that belongs to
   another shop. If a dashboard shows a project or team you don't recognise as BDH's, stop.
2. **Open a password manager** (Bitwarden, 1Password…). Every secret below goes there as well as
   into its dashboard.
3. **Know the difference:**
   - A **secret** gives access: tokens, API secrets, passwords, the backup passphrase.
   - A **plain value** only names something: the site address, an email address, an ID, a cloud name.
     You can share plain values. Never share secrets.

### Everything you will create

**GitHub secrets** (8; section 6):

| Name (exact)            | What it is                                               | Where it comes from                         |
| ----------------------- | -------------------------------------------------------- | ------------------------------------------- |
| `SUPABASE_ACCESS_TOKEN` | lets the pipeline run migrations and backups             | Supabase → Account → Access Tokens (2.4)    |
| `SUPABASE_PROJECT_ID`   | the project's ref (not secret, but kept with the others) | Supabase → Project Settings → General (2.2) |
| `SUPABASE_DB_PASSWORD`  | the database password                                    | chosen when the project is created (2.1)    |
| `BACKUP_PASSPHRASE`     | encrypts the database backups                            | made on your computer (5)                   |
| `VERCEL_TOKEN`          | lets the pipeline deploy                                 | Vercel → Account Settings → Tokens (4.4)    |
| `VERCEL_ORG_ID`         | the Vercel team's ID (not secret)                        | Vercel → Team Settings → General (4.4)      |
| `VERCEL_PROJECT_ID`     | the Vercel project's ID (not secret)                     | Vercel → Project → Settings → General (4.4) |
| `RESEND_API_KEY`        | sends the deploy emails                                  | Resend → API Keys (3.3)                     |

**GitHub repository variables** (3, plain values; section 6.3): `SITE_URL`, `NOTIFY_EMAIL_FROM`,
`NOTIFY_EMAIL_TO`.

**Vercel environment variables** (Production only; section 4.3): the app's own settings, such as
`NEXT_PUBLIC_SITE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, the Cloudinary keys and Resend.

---

## 1. Cloudinary (product and category pictures)

1. Sign in at cloudinary.com with **BDH's** account (or sign up with BDH's email).
2. Open **Settings → API Keys** (also reachable from the dashboard's "Go to API Keys").
3. Note the **Cloud name**: `<FILL: cloud name>`, a plain value.
4. Under **API Keys**, use the existing key or click **Generate New API Key**. You need:
   - **API Key**: `<FILL>` (plain value, but keep it with the secret).
   - **API Secret**: **SECRET: never paste into any chat**. It goes into Vercel only (4.3).
5. The folder doesn't need creating: the app uploads into `bdh/production` the first time a picture
   is saved.

**Check:** Settings → API Keys shows the key, with its secret hidden behind "Reveal".

> Pictures live in Cloudinary, not in the database, so **the pipeline's database backup does not
> include them**. For a copy, use Cloudinary's Settings → Backup (paid plans) or export the
> `bdh/production` folder from the Media Library from time to time.

---

## 2. Supabase (database and logins)

### 2.1 Create the project

1. Sign in at supabase.com with **BDH's** account. In the top-left switcher, pick (or create) the
   **BDH** organization.
2. Click **New project**:
   - **Name:** `bdh`
   - **Database Password:** click **Generate a password**, then copy it into your password manager.
     **SECRET: never paste into any chat.** It becomes the GitHub secret `SUPABASE_DB_PASSWORD`.
   - **Region:** **South Asia (Mumbai)**
3. Click **Create new project** and wait 1–2 minutes.
4. Don't create any tables. The first deploy creates everything from the migrations.

**Check:** the project's home page shows the project as healthy, with no error banner.

### 2.2 The project ref (Project ID)

1. Open **Project Settings → General**.
2. Copy **Project ID**: 20 letters, also in the address bar (`…/project/<this>`). It becomes the
   GitHub secret `SUPABASE_PROJECT_ID`.

**Check:** the ID in the settings matches the one in your browser's address bar.

### 2.3 The app's keys (for Vercel, not GitHub)

1. **Project Settings → Data API**: copy **Project URL**. This is `SUPABASE_URL`.
2. **Project Settings → API Keys**:
   - **Publishable key**: this is `SUPABASE_PUBLISHABLE_KEY`.
   - **Secret keys** → reveal or create one: this is `SUPABASE_SECRET_KEY`.
     **SECRET: never paste into any chat.** It can read and change everything; it goes into Vercel only.

**Check:** you have three values in your password manager: URL, publishable key, secret key.

### 2.4 Personal access token (for the pipeline)

1. Click your avatar → **Account preferences → Access Tokens**
   (supabase.com/dashboard/account/tokens).
2. Click **Generate new token**. Name it `bdh-github-deploy` and choose an expiry (90 days is a good
   default; put a reminder in your calendar).
3. Copy it once: **SECRET: never paste into any chat.** It becomes the GitHub secret
   `SUPABASE_ACCESS_TOKEN`.

A token can do everything your account can. Ideally make it with an account that belongs **only** to
the BDH organization.

**Check:** the token is listed with its expiry date.

### 2.5 Auth settings (logins)

1. **Authentication → Sign In / Providers**: Email on, **Allow new users to sign up: off** (the shop
   creates accounts itself), **Confirm email: off**.
2. **Authentication → URL Configuration**:
   - **Site URL:** `https://<FILL: shop domain>`.
   - **Redirect URLs:** add `https://<FILL: shop domain>/reset-password`.

**Check:** both pages show your values after a reload.

---

## 3. Resend (emails)

### 3.1 Verify the shop's domain

1. Sign in at resend.com with **BDH's** account. Open **Domains → Add Domain** and enter
   `<FILL: shop domain>`.
2. Resend shows DNS records (SPF/MX, DKIM, optionally DMARC). Add each one at your domain registrar,
   exactly as shown.
3. Click **Verify DNS Records** and wait; DNS can take from minutes to a few hours.

**Check:** the domain shows **Verified**.

### 3.2 The app's key (password-reset and contact emails)

1. **API Keys → Create API Key**: name `bdh-app`, permission **Sending access**, domain: the shop's.
2. Copy it: **SECRET: never paste into any chat.** It goes into **Vercel** as `RESEND_API_KEY` (4.3).

### 3.3 The deploy-email key (pipeline notifications)

1. **API Keys → Create API Key**: name `bdh-deploy-notify`, permission **Sending access**, domain:
   the shop's.
2. Copy it: **SECRET: never paste into any chat.** It goes into **GitHub** as `RESEND_API_KEY` (6.2).
   Keeping it separate from the app's key means you can revoke either one alone.

**Check:** both keys are listed with "Sending access".

---

## 4. Vercel (hosting)

### 4.1 Create the project

1. Sign in at vercel.com with **BDH's** account. In the top-left switcher, pick the **BDH** team.
2. Click **Add New… → Project**. Under "Import Git Repository", connect GitHub if asked (allow only
   the `bdh` repository), then **Import** `bdh`.
3. Leave the settings as detected:
   - Framework Preset **Next.js**, Root Directory `./`.
   - Build `npm run build`, Install `npm ci`.
4. Before clicking **Deploy**, open **Environment Variables** and do 4.3 now, or skip the build here.
   The pipeline makes the real production deploy; a first build started by the import is harmless
   and gets replaced.

**Check:** the project appears in the BDH team's project list.

### 4.2 Project settings

1. **Settings → General → Node.js Version:** `22.x`.
2. **Settings → Git:**
   - **Production Branch:** `main`.
   - The repository `bdh` is connected (that gives previews of pull requests).
   - Vercel never deploys `main` by itself: the repository's `vercel.json` turns that off, and the
     pipeline deploys production instead.
3. **Settings → Deployment Protection:** keep **Vercel Authentication** on (previews only for your
   team).

**Check:** Settings → Git shows `main` as the production branch and the repository as connected.

### 4.3 Environment variables (Production only)

Open **Settings → Environment Variables**. For each row, tick **only Production**: untick Preview and
Development. Previews must never hold production keys.

| Key (exact)                | Value                                                          | Secret?                               |
| -------------------------- | -------------------------------------------------------------- | ------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`     | `https://<FILL: shop domain>`, the same as GitHub's `SITE_URL` | no (public)                           |
| `SUPABASE_URL`             | from 2.3                                                       | no                                    |
| `SUPABASE_PUBLISHABLE_KEY` | from 2.3                                                       | no                                    |
| `SUPABASE_SECRET_KEY`      | from 2.3                                                       | **SECRET: never paste into any chat** |
| `CLOUDINARY_CLOUD_NAME`    | from section 1, step 3                                         | no                                    |
| `CLOUDINARY_API_KEY`       | from section 1, step 4                                         | keep private                          |
| `CLOUDINARY_API_SECRET`    | from section 1, step 4                                         | **SECRET: never paste into any chat** |
| `CLOUDINARY_FOLDER`        | `bdh/production`                                               | no                                    |
| `RESEND_API_KEY`           | the **app's** key from 3.2                                     | **SECRET: never paste into any chat** |
| `EMAIL_FROM`               | `Bharawan Di Hatti <no-reply@<FILL: shop domain>>`             | no                                    |
| `CONTACT_EMAIL_TO`         | the shop's inbox for the contact form                          | no                                    |

Optional ones (WhatsApp, Meta Pixel, PayFast…) are described in
`.env.example`; add them the same way when you use those features. Never put a secret in a variable
whose name starts with `NEXT_PUBLIC_`, because those reach every visitor's browser.

**Check:** every row shows only the **Production** badge.

### 4.4 Team ID, Project ID and token (for GitHub)

1. **Team ID:** team switcher → **Settings → General → Team ID** (`team_…`). For a personal account,
   use **Account Settings → General → Vercel ID**. It becomes the GitHub secret `VERCEL_ORG_ID`.
2. **Project ID:** Project → **Settings → General → Project ID** (`prj_…`). It becomes the GitHub
   secret `VERCEL_PROJECT_ID`.
3. **Token:** avatar → **Account Settings → Tokens → Create Token**. Name it `bdh-github-deploy`,
   **Scope:** the BDH team, **Expiration:** 90 days.
   Copy it once: **SECRET: never paste into any chat.** It becomes the GitHub secret `VERCEL_TOKEN`.

**Check:** the token is listed under the BDH scope with its expiry.

---

## 5. The backup passphrase

1. On your computer, open a terminal and run `openssl rand -base64 32`.
2. Copy the output into your password manager as "BDH backup passphrase".
   **SECRET: never paste into any chat.** It becomes the GitHub secret `BACKUP_PASSPHRASE`.
3. Without it, no backup can be opened. If you ever change it, keep the old one for 14 days: the
   backups made before the change still need it.

**Check:** the passphrase is saved in your password manager.

---

## 6. GitHub (the pipeline's settings)

### 6.1 The `production` environment

1. Open github.com → the `bdh` repository → **Settings → Environments → production** (it already
   exists; if not, click **New environment** and name it `production`).
2. **Deployment branches and tags:** choose **Selected branches and tags → Add deployment branch or
   tag rule** → `main`.
3. Don't add required reviewers. There is no approval step: merging a pull request is the approval.

**Check:** the environment shows "1 branch rule: main".

### 6.2 The 8 secrets

On the same `production` environment page, under **Environment secrets → Add environment secret**,
add each one. The name must be exact; paste the value from your password manager:

`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`, `SUPABASE_DB_PASSWORD`, `BACKUP_PASSPHRASE`,
`VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `RESEND_API_KEY` (the deploy-email key from 3.3).

All of these: **SECRET: never paste into any chat** (the two IDs aren't secret, but keep them together).

If GitHub offers no environment secrets (GitHub Free with a private repository), add the same 8 as
**Settings → Secrets and variables → Actions → Repository secrets** instead. The pipeline reads them
the same way.

**Check:** the environment (or repository) lists exactly these 8 names. Values are never shown.

### 6.3 The 3 variables

**Settings → Secrets and variables → Actions → Variables tab → New repository variable.** They must be
**repository** variables, not environment ones.

| Name (exact)        | Value                                                                                                                                                                         |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_URL`          | `https://<FILL: shop domain>`, no trailing slash, the same as Vercel's `NEXT_PUBLIC_SITE_URL`. Before the domain works, the project's `https://<project>.vercel.app` address. |
| `NOTIFY_EMAIL_FROM` | `BDH Deploys <deploys@<FILL: shop domain>>` (on the domain verified in 3.1)                                                                                                   |
| `NOTIFY_EMAIL_TO`   | `<FILL: your email>` (several: comma-separated)                                                                                                                               |

If old variables named `SUPABASE_PROJECT_REF`, `SUPABASE_POOLER_HOST`, `VERCEL_ORG_ID` or
`VERCEL_PROJECT_ID` exist under **Variables**, delete them: the pipeline no longer reads them.

**Check:** the Variables tab lists the 3 names with your values.

### 6.4 Actions settings, notifications and one label

1. **Settings → Actions → General:**
   - **Fork pull request workflows:** "Require approval for all external contributors".
   - **Workflow permissions:** "Read repository contents and packages permissions".
2. **Settings → General → Pull Requests:** tick "Automatically delete head branches".
3. On the repository page, click **Watch → Custom → Issues** (the pipeline opens an issue when a deploy fails).
4. Your avatar → **Settings → Notifications → Actions:** "Only notify for failed workflows", by email.
5. Optional: **Issues → Labels → New label** `allow-destructive-migration` (the approval label of
   `docs/CICD.md`, section 7).

**Check:** Settings → Actions → General shows the two choices saved.

---

## 7. The first push and pull request

1. On your computer, in the project folder:
   ```bash
   git checkout ci/auto-deploy
   git status                      # stage nothing else; the branch's commits are already made
   git push -u origin ci/auto-deploy
   ```
2. Open the pull request:
   - **Browser:** github.com → `bdh` → the yellow "ci/auto-deploy had recent pushes" bar →
     **Compare & pull request** → base `main` → **Create pull request**.
   - **Or terminal:** `gh pr create --base main --head ci/auto-deploy --title "ci: automatic deploys" --body "See docs/CICD.md"`
3. Wait for the **5 checks**: "Typecheck, lint, unit tests, build", "Migration safety",
   "Migrations and database tests", "Smoke tests and API parity", "Dependency audit and secret scan".
   They take about 5 minutes.

Pushing alone runs nothing. Only the pull request starts the checks, and no secret is used by them.

**Check:** the pull request shows 5 green checks. Don't merge yet if section 8 isn't done.

---

## 8. Protect `main` (after the first pull request has run)

GitHub only lists check names once they have run once, so do this now.

1. **Settings → Rules → Rulesets → New ruleset → New branch ruleset.**
2. **Ruleset Name:** `main`. **Enforcement status:** Active.
3. **Target branches → Add target → Include default branch.**
4. Tick:
   - **Restrict deletions**
   - **Require a pull request before merging** (required approvals: 0 if you work alone)
   - **Require status checks to pass** → tick **Require branches to be up to date before merging**
     → **Add checks** → add the 5 names from section 7
   - **Block force pushes**
5. Leave **Bypass list** empty. Click **Create**.

On a private repository, rulesets need GitHub Pro (personal) or Team. On GitHub Free the page may say
they aren't enforced.

**Check:** the pull request's merge box now lists the 5 checks as **Required**.

---

## 9. The first production deploy

Before merging, sections 1–6 must be done. Otherwise the deploy stops safely at its settings check,
opens an issue and changes nothing.

1. On the pull request, click **Merge pull request → Confirm merge**.
2. Open **Actions → Deploy** → the new run. The jobs go one after another:
   1. checks, and the smoke tests on a test stack
   2. Back up the production database
   3. Apply database migrations
   4. Deploy to Vercel production
   5. Smoke-test production
   6. Notify
3. Open the run's **Summary**:
   - "Database before this deploy"
   - "Migrations to apply" (all of them, the first time)
   - "Database after this deploy"
   - the backup line
   - "Live: https://…"
   - the smoke-test table (product, category and brand pages say "skipped" until the shop has some)
4. Under **Artifacts**: `db-backup-<number>`.
5. Your inbox: "BDH production deploy succeeded".

**Check:** the run is green, and `https://<FILL: shop domain>/api/health` shows `ok`.

---

## 10. The first admin account

Do this on your own computer, once, after the first deploy.

1. In the project folder, create a file named `.env.production.local`. Git ignores it. Put in
   exactly two lines, with the values from 2.3:
   ```
   SUPABASE_URL=<FILL: project URL>
   SUPABASE_SECRET_KEY=<FILL: secret key>
   ```
   **SECRET: never paste into any chat.** Type or paste it only into this file on your own machine.
2. In a terminal, from the project folder:
   ```bash
   read -rs ADMIN_PASSWORD && export ADMIN_PASSWORD     # type the password (8+ characters), then Enter
   npm run admin:create:production -- --username <FILL: username> --email <FILL: email> --role super_admin
   unset ADMIN_PASSWORD
   ```
3. Delete `.env.production.local` when you're done, or keep it only on an encrypted disk.

**Check:** you can log in at `https://<FILL: shop domain>/admin/login` with that username.

---

## 11. One deliberate rollback (practice it once)

You need at least **two** production deploys first, so there is something to roll back to.

1. Merge one harmless change (for example a wording fix in a doc) through a pull request.
   **Check:** a second green Deploy run; its "Migrations to apply" is empty.
2. **Actions → Rollback → Run workflow**:
   - **Use workflow from:** `main`
   - **target:** leave empty (the previous production deployment)
   - **reason:** `practice rollback`
   - Click **Run workflow**.
     **Check:** the run is green, the email says "rollback succeeded", and Vercel → Deployments shows
     the older deployment as Current.
3. Go forward again: **Actions → Deploy → Run workflow** (on `main`).
   **Check:** the newest deployment is Current again in Vercel, and the run is green.

The rollback only moves the app. The database is never rolled back by it. For damaged data, see
`docs/CICD.md`, section 8.2.

---

## 12. Merging with the `feature/brand-browse-ci-payfast` branch

That branch also changes CI, so expect conflicts when both reach `main`. Merge the one that's ready
first, then update the other from `main` and resolve:

| File                               | What to keep                                                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/ci.yml`         | Both rewrote it. Keep all of their checks (Prettier, coverage, env check, Lighthouse…) **and** this branch's "Migration safety" job, the `npm run ci:test` step and the SHA-pinned actions. |
| `vercel.json`                      | Both changes: their `"crons"` **and** this branch's `"git": { "deploymentEnabled": { "main": false } }`.                                                                                    |
| `CLAUDE.md`, `package.json`        | Keep both sides' lines (their scripts and this branch's `ci:test`).                                                                                                                         |
| `.github/workflows/production.yml` | Stays deleted (`deploy.yml` replaces it).                                                                                                                                                   |

After the merge:

1. Their `scripts/ci/check-env.ts` checks that every environment variable the code reads is
   documented. Add the pipeline-only names that this branch's `scripts/ci/*.ts` read to its
   `PLATFORM` list: `SITE_URL`, `NEEDS`, `WORKFLOW`, `DEPLOY_URL`, `ROLLBACK_REASON`, `PR_LABELS`,
   `NOTIFY_EMAIL_FROM`, `NOTIFY_EMAIL_TO`, `GITHUB_ACTOR`, `GITHUB_REPOSITORY`, `GITHUB_RUN_ID`,
   `GITHUB_SERVER_URL`, `GITHUB_STEP_SUMMARY`.
2. PayFast needs its own Vercel **Production** variables (`PAYFAST_*`, `CRON_SECRET`; see that
   branch's `docs/PAYMENTS.md`), all **SECRET: never paste into any chat** except the mode.
3. Their branch keeps a reviewed test value in `.gitleaksignore`. Merge it before (or together with)
   anything that runs the secret scan over all branches, or the "Dependency audit and secret scan"
   check will flag it.

**Check:** after resolving, run `./run-tests.sh` locally; the pull request shows all checks green.

---

## 13. Troubleshooting

| You see                                                | Look at                           | Fix                                                                                                  |
| ------------------------------------------------------ | --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| "Missing GitHub secrets (environment "production"): …" | the failed job's log              | add the named secrets exactly (6.2)                                                                  |
| "Missing the GitHub variable SITE_URL"                 | the smoke job                     | add `SITE_URL` as a **repository** variable (6.3)                                                    |
| `supabase link` fails                                  | "Back up the production database" | check `SUPABASE_PROJECT_ID`, that `SUPABASE_ACCESS_TOKEN` hasn't expired, and `SUPABASE_DB_PASSWORD` |
| A migration fails                                      | "Apply database migrations"       | nothing was deployed; fix with a new migration in a pull request                                     |
| `vercel pull`: project not found                       | "Deploy to Vercel production"     | `VERCEL_ORG_ID` / `VERCEL_PROJECT_ID` wrong, or the token isn't scoped to the BDH team               |
| Smoke test fails on robots or sitemap                  | the smoke table in the Summary    | Vercel's `NEXT_PUBLIC_SITE_URL` ≠ GitHub's `SITE_URL`; make them equal, then Deploy → Run workflow   |
| Smoke test fails on a page                             | Vercel → the project → Logs       | roll back (section 11, step 2), then fix                                                             |
| Pictures don't upload                                  | Vercel Production variables       | the four `CLOUDINARY_*` values (4.3)                                                                 |
| No deploy email                                        | the Notify job's warning          | `RESEND_API_KEY` (GitHub), `NOTIFY_EMAIL_FROM` on a verified domain, `NOTIFY_EMAIL_TO`               |
| Password-reset or contact emails don't arrive          | Resend → Logs                     | the **app's** `RESEND_API_KEY`, `EMAIL_FROM`, `CONTACT_EMAIL_TO` in Vercel                           |
| "Migration safety" fails                               | the job's annotations             | make the migration backward compatible, or add the label `allow-destructive-migration` and re-run    |
| The ruleset can't find the checks                      | —                                 | run one pull request first (section 8)                                                               |
| An issue "Production deploy failed" is open            | the issue's run link              | fix the cause; the next green deploy closes it                                                       |

More in `docs/CICD.md`, section 12.

---

## 14. Security checklist

- [ ] All accounts and projects are BDH's own; nothing belongs to another shop.
- [ ] Every secret is only in GitHub secrets, Vercel variables and your password manager: never in a
      file in the repository, a commit, an email or any chat.
- [ ] Vercel variables are ticked **Production** only; no secret has a `NEXT_PUBLIC_` name.
- [ ] `SUPABASE_SECRET_KEY` exists only in Vercel (and briefly in `.env.production.local`, deleted after section 10).
- [ ] The `production` environment is limited to `main`.
- [ ] The tokens have expiry dates, with reminders set: Supabase (2.4), Vercel (4.4).
- [ ] Two separate Resend keys (app and deploy emails), both "Sending access" only.
- [ ] The backup passphrase is in your password manager (without it backups can't be opened).
- [ ] Vercel Deployment Protection is on for previews.
- [ ] The ruleset on `main` is active: pull request required, 5 checks, no force pushes.
- [ ] Fork pull requests need approval (6.4).
- [ ] You watch the repository's issues and get Actions failure emails.
- [ ] To rotate a credential: create the new one, update GitHub or Vercel, then revoke the old one
      (`docs/CICD.md`, section 11).
