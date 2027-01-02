# Production deployment guide

How the Bharawan Di Hatti store runs in production, how it is deployed, and how to operate it. This
describes this project's actual configuration. Checklist for launch day:
`docs/PRODUCTION_LAUNCH_CHECKLIST.md`. Security details: `docs/SECURITY_AUDIT.md`.

**The workflow in one line:** create a branch → develop → test → open a pull request → CI checks →
merge into `main` → production deploys itself (database migrations, then the site).

---

## 1. Architecture overview

```
Browser ──HTTPS──▶ Vercel (Next.js 16, region bom1 / Mumbai)
                     ├─ pages (server-rendered storefront, client-rendered admin)
                     ├─ /api/* route handlers ─▶ in-process backend (lib/server/backend)
                     │                               └─▶ Supabase (Postgres + Auth), secret key, server only
                     ├─ images ─▶ Cloudinary (upload, delivery with f_auto/q_auto)
                     └─ email ─▶ Resend (password reset, contact form)
```

- **One application.** The Next.js app serves the pages and the API. The backend (a TypeScript port of
  the old Rails API) runs inside the same serverless functions; there is no separate backend service.
- **Database and auth:** Supabase project in `ap-south-1` (Mumbai), next to the Vercel region `bom1`
  (set in `vercel.json`). The browser never talks to Supabase: every table has row level security with
  no policies and no grants for `anon` / `authenticated`; the server uses the secret key.
- **Images:** Cloudinary (not Supabase Storage). **Email:** Resend.
- **Roles:** customers (`public.users`); staff (`public.admin_users`) with `super_admin`, `admin`,
  `stock_manager`.
- **Deployment:** GitHub Actions (`.github/workflows/deploy.yml`) deploys `main` after every merge:
  checks → encrypted database backup → Supabase migrations → Vercel production → smoke test →
  notification. It is the only way production changes: Vercel's Git integration builds previews of
  other branches but never `main` (`vercel.json` → `git.deploymentEnabled.main: false`). The full
  pipeline manual is `docs/CICD.md`.

## 2. Local development setup

Prerequisites: Node 22, Docker, the Supabase CLI.

```bash
git clone <the BDH repository> bdh && cd bdh   # TODO(BDH): the new private repository
npm ci
cp .env.example .env.local      # then fill it in (section 3)
supabase start                  # local Supabase (API :26421, DB :26422)
supabase status -o env          # copy API_URL / PUBLISHABLE_KEY / SECRET_KEY into .env.local
npm run db:reset                # migrations + supabase/seed.sql + the seeded logins
npm run dev                     # http://localhost:3000, admin at /admin/login
```

Seeded logins (local only): customers `ali@example.com` / `password123`, `sara@example.com` /
`password456`; admins `superadmin` / `superadmin123` (admin), `stockmanager` / `stockmanager123`,
`owner` / `owner12345` (super admin). Tests: `./run-tests.sh`, and see `TESTING.md`.

## 3. Required environment variables

| Variable                                                  | Scope                        | Production value                           | Where it comes from                                                                                                                                                                                                               |
| --------------------------------------------------------- | ---------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`                                    | public                       | `https://www.bharawandihatti.com`          | the domain                                                                                                                                                                                                                        |
| `SUPABASE_URL`                                            | server                       | `https://<project-ref>.supabase.co`        | Supabase → Project Settings → Data API                                                                                                                                                                                            |
| `SUPABASE_PUBLISHABLE_KEY`                                | server                       | `sb_publishable_…`                         | Supabase → Project Settings → API Keys                                                                                                                                                                                            |
| `SUPABASE_SECRET_KEY`                                     | server, **secret**           | `sb_secret_…`                              | Supabase → Project Settings → API Keys (the eye icon shows the whole key; from the CLI, `supabase projects api-keys --reveal`, since without `--reveal` it prints a masked value that the API refuses)                            |
| `CLOUDINARY_CLOUD_NAME`                                   | server                       | the cloud name                             | Cloudinary console → Settings → API Keys                                                                                                                                                                                          |
| `CLOUDINARY_API_KEY`                                      | server                       | the key                                    | same                                                                                                                                                                                                                              |
| `CLOUDINARY_API_SECRET`                                   | server, **secret**           | the secret                                 | same                                                                                                                                                                                                                              |
| `CLOUDINARY_FOLDER`                                       | server                       | `bdh/production`                           | fixed                                                                                                                                                                                                                             |
| `RESEND_API_KEY`                                          | server, **secret**           | `re_…`                                     | Resend → API Keys                                                                                                                                                                                                                 |
| `EMAIL_FROM`                                              | server                       | `Bharawan Di Hatti <no-reply@example.com>` | a sender on the domain verified in Resend                                                                                                                                                                                         |
| `CONTACT_EMAIL_TO`                                        | server                       | the shop's inbox                           | the owner                                                                                                                                                                                                                         |
| `AUTH_INTERNAL_EMAIL_DOMAIN`                              | server, optional             | `accounts.example.com` (default)           | –                                                                                                                                                                                                                                 |
| `NEXT_PUBLIC_META_PIXEL_ID`                               | public, optional             | the Pixel ID (digits)                      | Meta Events Manager → Data sources → the pixel. Built into the pages: after setting or changing it, rerun the Deploy workflow. Unset = no Meta Pixel                                                                              |
| `META_CAPI_TOKEN`                                         | server, **secret**, optional | the Conversions API token                  | Events Manager → the pixel → Settings → Conversions API → Generate access token. Unset = no server-side Purchase. Sent for website checkout orders only: never for the mobile app's (`X-App-Platform`).                           |
| `META_CAPI_TEST_EVENT_CODE`                               | server, optional             | unset                                      | Events Manager → Test Events, only while testing the Conversions API; remove afterwards                                                                                                                                           |
| `WHATSAPP_TOKEN`                                          | server, **secret**, optional | a permanent System User token              | Meta Business Settings → System users. Section 39                                                                                                                                                                                 |
| `WHATSAPP_PHONE_NUMBER_ID`                                | server, optional             | digits                                     | Meta app → WhatsApp → API Setup                                                                                                                                                                                                   |
| `WHATSAPP_APP_SECRET`                                     | server, **secret**, optional | the app secret                             | Meta app → App settings → Basic                                                                                                                                                                                                   |
| `WHATSAPP_VERIFY_TOKEN`                                   | server, **secret**, optional | any long random string                     | you choose it; the same in the webhook set-up                                                                                                                                                                                     |
| `WHATSAPP_TEMPLATE_NAME` / `WHATSAPP_TEMPLATE_LANG`       | server, optional             | `order_confirmation` / `en`                | the approved template's name and language code, exactly as WhatsApp Manager shows them (`en` and `en_US` are different)                                                                                                           |
| `WHATSAPP_API_VERSION`                                    | server, optional             | `v26.0`                                    | Meta's Graph API version; only when Meta retires the default                                                                                                                                                                      |
| `APP_IOS_LATEST_VERSION` / `APP_ANDROID_LATEST_VERSION`   | server, optional             | the newest store version (`1.2.0`)         | the mobile app's releases: below it the app suggests an update (section 40)                                                                                                                                                       |
| `APP_IOS_MINIMUM_VERSION` / `APP_ANDROID_MINIMUM_VERSION` | server, optional             | unset                                      | below it the app blocks checkout; only for a critical security fix or a breaking API change (section 40)                                                                                                                          |
| `APP_UPDATE_MESSAGE`                                      | server, optional             | unset                                      | text the app shows with a forced update                                                                                                                                                                                           |
| `APP_IOS_STORE_URL` / `APP_ANDROID_STORE_URL`             | server, optional             | the App Store / Google Play page (https)   | App Store Connect, Play Console                                                                                                                                                                                                   |
| `SENTRY_DSN`                                              | server, optional             | the DSN                                    | sentry.io → the website's project → Project settings → Client Keys. Unset = no error reports (section 40)                                                                                                                         |
| `IDEMPOTENCY_SECRET`                                      | server, **secret**           | 32 random bytes, base64                    | `openssl rand -base64 32`, made once for production (never the local one). Encrypts a guest's order link kept a day for the app's safe retries. Unset = the `Idempotency-Key` header is ignored (section 40)                      |
| `APPLE_TEAM_ID`                                           | server, optional             | the Team ID (`ABCDE12345`)                 | Apple Developer → Membership details. Public (it is in the file). Links open the iOS app through `/.well-known/apple-app-site-association`; unset = that file answers 404 (section 40)                                            |
| `EXPO_ACCESS_TOKEN`                                       | server, **secret**, optional | an Expo access token                       | expo.dev → the account (or a robot user) → Access tokens → Create token, with push permission. Production only. Order notifications to the mobile app; unset = none are sent and `flags.push` is false (section 40, docs/PUSH.md) |

Never set in production: `RATE_LIMIT_IP_SCALE` (tests only), `FRONTEND_URL` (retired). Vercel provides
`VERCEL_ENV` and `VERCEL_PROJECT_PRODUCTION_URL` itself. A production server logs the names of missing
required variables at start (`instrumentation.ts` → `lib/server/env-check.ts`).

**CI-only settings** (GitHub → Settings → Environments → `production`): the secrets
`SUPABASE_DB_PASSWORD` and `VERCEL_TOKEN`, and the variables `SUPABASE_PROJECT_REF`, `VERCEL_ORG_ID`
and `VERCEL_PROJECT_ID` (optional: `SUPABASE_POOLER_HOST`) (section 12).

## 4. `.env.example`

`.env.example` is the committed template: every variable with a placeholder and a comment, grouped as
public, Supabase, Cloudinary, Resend, store, and tests-only. It never holds a real value. Local
development copies it to `.env.local` (git-ignored). Production values live in Vercel; the ones a
maintainer needs on their machine for production scripts (creating an admin) go in
`.env.production.local` (git-ignored, deleted after use).

## 5. Supabase setup

- **Project:** created with the Supabase CLI (`supabase projects create`), region `ap-south-1`, a
  generated database password stored only in the maintainer's password manager and the GitHub secret
  `SUPABASE_DB_PASSWORD`.
- **Link:** `supabase link --project-ref <ref>` (from the repo root).
- **API:** the Data API (PostgREST) stays enabled for the `public` schema: the server's secret-key
  client uses it. Public access is closed by RLS and grants, not by disabling the API.
- **Keys:** the new API keys (publishable `sb_publishable_…`, secret `sb_secret_…`). Only the server
  holds them.

## 6. Supabase database setup

- **Schema:** the migrations in `supabase/migrations/` (Rails baseline, security baseline, API views
  and functions, product options, packs, variants, settings, production hardening). Apply to a new or
  existing project with `supabase db push` (CI does this on every merge).
- **No seed data in production.** `supabase/seed.sql` is local test data and is never pushed
  (`db push` doesn't run it). The migrations insert the one `store_settings` row.
- **Initial accounts:** one `super_admin` and one `admin`, created with
  `ADMIN_PASSWORD=… npm run admin:create:production -- --username <u> --email <e> --role super_admin`
  (reads `.env.production.local`). Customers register on the site.
- **Catalog:** empty at launch; admins add categories and products, or import the Excel file.

## 7. Supabase RLS setup

The model is **deny by default for everyone but the server**:

- every table in `public` has RLS enabled and **no policies**, so `anon` and `authenticated` (the
  publishable key and user JWTs) can read or write nothing;
- `anon` / `authenticated` have no table, sequence or function privileges (revoked in
  `20260925000002_security_baseline.sql`, including default privileges for future objects);
- functions are executable by `service_role` only; views are `security_invoker`;
- all authorization happens in the backend (`lib/server/backend/auth.ts`: roles, ownership, the
  super-admin-only archive), which uses the secret key.

Policies are not needed because no client queries the database directly. If a future feature needs
direct client access, add explicit, tested policies for that table only.

## 8. Supabase Storage setup

Not used: product and category images are on Cloudinary (`lib/server/cloudinary.ts`, folder
`CLOUDINARY_FOLDER`). The project must have **no storage buckets**; if one is ever created, it must be
private with explicit policies. Cloudinary: use an API key made for production; uploads are validated
server-side (type by magic bytes, ≤ 4 MB) and named randomly.

## 9. Authentication configuration

Supabase Auth, set through the Management API or Dashboard → Authentication:

| Setting                     | Value                                            | Why                                                                                                   |
| --------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Site URL                    | `https://www.bharawandihatti.com`                | links                                                                                                 |
| Redirect URLs               | `https://www.bharawandihatti.com/reset-password` | the reset page                                                                                        |
| Allow new users to sign up  | **off**                                          | the backend creates accounts with the admin API; nobody may sign up directly with the publishable key |
| Minimum password length     | 8                                                | matches `lib/password-policy.ts`                                                                      |
| Refresh token rotation      | on (reuse interval 10 s)                         | stolen refresh tokens stop working                                                                    |
| Email OTP / recovery expiry | 7200 s                                           | the reset email says 2 hours                                                                          |
| Access token (JWT) expiry   | 3600 s                                           | the browser refreshes before expiry                                                                   |
| Email confirmation          | off                                              | accounts are created confirmed by the backend                                                         |

Supabase sends no email: reset links are generated with the admin API and sent through Resend, so no
SMTP setup is needed in Supabase. Admins log in by username (their Auth email is synthetic,
`admin-<id>@accounts.example.com`). Brute force is limited by the app (section 21).

## 10. Vercel setup

- **Project:** a new Vercel project for BDH (TODO(BDH): create it), deployed to production by `deploy.yml` (Vercel's Git integration only builds previews of branches other than `main`; `docs/CICD.md`).
- **Framework:** Next.js (auto-detected; `vercel.json` also says so). Root directory: repository root.
  Build: `next build` (default). Install: `npm ci` (default with the lockfile; `.npmrc` sets
  `legacy-peer-deps`). Output: Next.js default. Node.js: 22.x (`package.json` `engines`).
- **Region:** `bom1` (`vercel.json` `regions`), next to the Supabase database.
- **Git deployments of `main` are off** (`vercel.json` → `git.deploymentEnabled.main: false`): the
  GitHub repository stays connected and Vercel builds previews of the other branches, but never
  `main`. Production is deployed only by the Deploy workflow (`deploy.yml`) after a merge into `main`,
  once the backup and the migrations are done (`docs/CICD.md`). Don't use **Promote to Production**
  or **Redeploy** on the Vercel dashboard to ship code (section 28): a promoted preview skips the
  migrations. Promoting previews of Dependabot and feature branches once broke the live order page
  this way (validation report). To go back to an earlier deployment, use the Rollback workflow
  (`docs/CICD.md`, section 8).
- **Deployment protection:** Vercel Authentication on everything except the custom domains (the
  project's current setting): `*.vercel.app` URLs need a Vercel login. The smoke test uses the custom
  domain.
- The project's own Node.js setting says 24.x; `engines` in `package.json` overrides it with 22.x (the
  version CI tests on).

## 11. Vercel environment variables

Project → Settings → Environment Variables:

- **Production:** every variable of section 3. `NEXT_PUBLIC_SITE_URL` is built into the pages, so
  after changing it, redeploy (rerun the Deploy workflow).
- **Preview:** pull-request previews run without database keys (there is no staging project;
  `docs/CICD.md`, section 4). Never put production secrets there.
- **Development:** not used (local development uses `.env.local`).

Left over from the Rails setup: `RAILS_API_URL` and `NEXT_PUBLIC_API_URL` (the new code reads neither)
and `RESEND_API_KEY` on Preview and Development. Keep them until the new site is confirmed live (a
rollback to an old deployment keeps that deployment's own variables anyway), then remove the two Rails
variables and take the Resend key off Preview and Development.

Use `vercel env ls` to list them; `vercel env pull .env.production.local --environment=production` downloads
them for a one-off local task (delete the file afterwards).

## 12. Production deployment steps (CI/CD)

`docs/CICD.md` is the manual: what each workflow does, every GitHub secret and variable, the
`production` environment, branch protection, the first deployment, how to test the pipeline, migration
safety, rollback and restore, and notifications. In short:

```
feature branch ──pull request──▶ ci.yml (5 checks) + Vercel preview ──merge──▶ main
                                                                                 │
     deploy.yml: checks ─▶ backup (encrypted dump) ─▶ migrate (dry run, then push) ─▶ deploy (Vercel) ─▶ smoke ─▶ notify
```

- **`ci.yml`** (every pull request into `main`, no secrets): typecheck/lint/unit tests/build, migration
  safety (`scripts/ci/check-migrations.ts`), every migration on a fresh database with pgTAP, the
  end-to-end and parity suites, the dependency audit and the secret scan.
- **`deploy.yml`** (every push to `main`, one at a time): the GitHub secrets `SUPABASE_ACCESS_TOKEN`,
  `SUPABASE_PROJECT_ID`, `SUPABASE_DB_PASSWORD`, `BACKUP_PASSPHRASE`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`,
  `VERCEL_PROJECT_ID` and `RESEND_API_KEY` (environment `production`), and the repository variables
  `SITE_URL`, `NOTIFY_EMAIL_FROM` and `NOTIFY_EMAIL_TO`.
- **`rollback.yml`** (by hand): Vercel back to an earlier production deployment, then the smoke test.

## 13. Preview deployment steps

Vercel's Git integration builds a preview of every branch except `main` once the repository is
connected (`docs/CICD.md`, section 4). Previews get no production environment variables (there is no
staging project), so pages that read the catalogue fail there; the pull request's end-to-end check
covers behaviour. Previews are `noindex` (`lib/site.ts`) and behind Vercel Authentication.

## 14. Domain configuration

The shop's address is `https://www.bharawandihatti.com`. In Vercel → Project → Settings → Domains,
`www.bharawandihatti.com` is the main domain and `bharawandihatti.com` redirects permanently to it.
Vercel issues and renews the HTTPS certificates. HTTP redirects to HTTPS automatically; HSTS is sent by
the app. Then set `NEXT_PUBLIC_SITE_URL=https://www.bharawandihatti.com` in Vercel, the same value in the
GitHub variable `SITE_URL`, and `AUTH_INTERNAL_EMAIL_DOMAIN=accounts.<domain>`. `docs/CICD.md` 3.11 lists
every place to change if the address ever changes.

## 15. DNS requirements

At the domain's DNS host, add the records Vercel shows for the domain:

| Host       | Type  | Value                                    |
| ---------- | ----- | ---------------------------------------- |
| `www`      | CNAME | the project-specific target Vercel shows |
| `@` (apex) | A     | the IP Vercel shows                      |

These must be the only A, AAAA and CNAME records for the two names. The domain's DNS is at GoDaddy, whose
parking or forwarding page adds A records of its own for `@` (`15.197.148.33` and `3.33.130.190`). While
they are there, the bare domain shows GoDaddy's page to some visitors, and Vercel may not be able to issue
its certificate, so the others get a security warning. Delete them, and turn off GoDaddy's forwarding if it
is on.

For email (Resend → Domains → Add domain → `<domain>`), add the records Resend lists: the SPF records
on `send` (MX and TXT), the DKIM TXT on `resend._domainkey`, and optionally a DMARC TXT on `_dmarc`.
Then click Verify in Resend. DNS changes can take minutes to a few hours. Keep any
`google-site-verification=…` TXT record (Search Console) once added.

## 16. Production URL configuration

All absolute URLs come from `NEXT_PUBLIC_SITE_URL` through `lib/site.ts` (`siteUrl`, `absoluteUrl`):
canonical URLs, Open Graph URLs, the sitemap and robots, and password-reset links. Nothing in the code
hardcodes the domain or localhost (localhost is only the development fallback). On Vercel without the
variable, the production domain Vercel reports is used over HTTPS.

## 17. SEO configuration

`lib/seo.ts` (titles, descriptions, canonicals, Open Graph/Twitter, robots) with page data from
`pageSEO`; one H1 per page; category pages at `/categories/{slug}`; products at `/products/{slug}`
(ids redirect); search results `noindex`; private and admin pages `noindex`; preview deployments
`noindex`.

## 18. Sitemap configuration

`app/sitemap.ts`, built per request from the live data: home, `/products`, every category page, every
published product, `/contact`. Drafts, deleted items and private pages are never listed. URL:
`https://www.bharawandihatti.com/sitemap.xml`; submit it in Google Search Console and Bing Webmaster
Tools.

## 19. Robots configuration

`app/robots.ts`: on production, `Allow: /`, `Disallow` for `/admin`, `/api/`, `/cart`, `/checkout`,
`/orders`, `/order-confirmation`, `/login`, `/register`, `/forgot-password`, `/reset-password`,
`/change-password`, plus `Sitemap:` and `Host:`. On previews (`VERCEL_ENV` ≠ `production`):
`Disallow: /`.

## 20. Structured data

JSON-LD from `lib/seo-schema.ts`: `Store` + `WebSite` (with `SearchAction`) on the home page;
`Product` with `Offer`/`AggregateOffer` (PKR, availability) and `BreadcrumbList` on product pages;
`BreadcrumbList` on category pages. Only real data is included (no photo → no image field; no price →
no product schema).

## 21. Security configuration

- **Headers** (`next.config.mjs`): CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy,
  Permissions-Policy; no `X-Powered-By`.
- **Rate limits** (`lib/server/rate-limit.ts`, `public.rate_limits`): logins, registration, password
  reset and change, contact form, orders. 429 with a friendly message.
- **Server-side authorization** on every API action; costs are for admins only; prices and stock are
  set by the server.
- **Secrets:** only in Vercel, GitHub environment secrets and the maintainer's password manager.
- **Dependencies:** `npm audit` in CI, Dependabot weekly.
- Details and the accepted residual risk (tokens in `localStorage`): `docs/SECURITY_AUDIT.md`.

## 22. Admin security considerations

- **Roles:** `super_admin` (everything, plus Deleted items and restore), `admin` (catalog, orders,
  settings, delete), `stock_manager` (products, import/export; no orders, settings or delete). The API
  enforces each (`RULES` in `lib/server/backend/auth.ts`); the UI only hides what the API refuses.
- **Accounts:** one person per account; strong unique passwords (the production ones are generated);
  failed logins lock an account for 15 minutes after 10 attempts. Create admins only with the script
  (the password comes from `ADMIN_PASSWORD`, not the command line).
- **Leaving staff:** delete their `admin_users` row and Auth user (Supabase → Authentication → Users),
  or change their password; the next request with their token is refused.
- **Deleting never destroys data:** deleted products and categories are archived; the super admin
  reviews and restores them under Deleted items.
- The admin is `noindex, nofollow` and disallowed in `robots.txt`.

## 23. Database backup and recovery

- Supabase takes **daily backups** (retention depends on the plan: 7 days on Pro; the Free plan has no
  downloadable backups). Point-in-time recovery is a paid add-on: enable it once orders matter.
- Before any risky migration, take a manual dump:
  `supabase db dump --linked -f backup-$(date +%F).sql` (and `--data-only` for the data), and keep it
  outside the repository.
- Restore: Supabase Dashboard → Database → Backups (or `psql` with the dump into a fresh project).
- Deleting in the admin never loses data (soft delete), so most "undo" needs no restore.

## 24. Deployment verification checklist

After each production deployment (the smoke job does the first four):

- [ ] `https://www.bharawandihatti.com/api/health` → `{"status":"ok"}`
- [ ] `/robots.txt` names the production sitemap; `/sitemap.xml` lists live products
- [ ] Response headers include CSP, HSTS, `X-Frame-Options: DENY`
- [ ] Home, a category page and a product page load, with prices
- [ ] Admin login works (username + password)
- [ ] The Vercel deployment shows "Ready" and the GitHub run is green

## 25. Post-deployment testing checklist

- [ ] Customer: register, log in, add a simple product and a sized product (modal) to the cart,
      checkout with cash on delivery, see the order under My orders
- [ ] Password reset email arrives from `EMAIL_FROM` and the link opens `/reset-password`
- [ ] Contact form email arrives at `CONTACT_EMAIL_TO`
- [ ] Admin: create a product with an image (uploads to `bdh/production`), edit it, delete it;
      the super admin sees it under Deleted items and restores it
- [ ] Stock manager: no Orders, Settings or Deleted items; delete is refused
- [ ] With a minimum order set (section 36): a cart below it can't check out; at the minimum it can
- [ ] Import/export round trip with the exported workbook
- [ ] Wrong passwords ×11 on a test account → "Too many attempts…"
- [ ] Browser console: no errors on home, product, cart, checkout, admin

## 26. Troubleshooting guide

| Symptom                                                         | Check                                                                                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Pages load, data calls fail ("Something went wrong on our end") | Vercel → Logs: `[config] Missing environment variables` or Supabase errors; the Supabase variables in Vercel Production |
| Reset or contact emails never arrive                            | `RESEND_API_KEY`, `EMAIL_FROM` on a **verified** Resend domain, `CONTACT_EMAIL_TO`; Resend → Logs                       |
| Image upload fails                                              | the Cloudinary variables; the file is ≤ 4 MB and JPEG/PNG/GIF/WebP                                                      |
| Everyone gets "Too many attempts"                               | `RATE_LIMIT_IP_SCALE` must not be set; client IPs in logs; clear with `delete from rate_limits` (SQL editor) if needed  |
| `deploy.yml` fails at migrate                                   | the migration's error in the job log; nothing was deployed; fix forward in a new PR (section 29)                        |
| `deploy.yml` fails at deploy                                    | Vercel build log in the job; the site stays on the previous deployment                                                  |
| Anything else in the pipeline                                   | `docs/CICD.md`, "Troubleshooting"                                                                                       |
| Search results show preview URLs                                | previews are `noindex`; request removal in Search Console                                                               |
| Admin redirected to login immediately                           | the token was refused: the account was removed or the Supabase keys changed                                             |

## 27. Rollback procedure

- **Code:** GitHub → Actions → **Rollback** → Run workflow (on `main`), or Vercel → Project →
  Deployments → the last good production deployment → ⋯ → **Instant Rollback**, or
  `vercel rollback <deployment-url>`. Then revert the bad commit in a pull request so `main` matches
  what runs; the next deploy goes live as usual. Details: `docs/CICD.md`, "Rollback".
- **Database:** migrations are not rolled back automatically. Write a new migration that undoes the
  change (forward fix) and merge it; for data loss, restore from a backup (section 23, or the
  encrypted dump each deploy keeps for 14 days: `docs/CICD.md`, section 8.2). Because migrations are
  kept backward compatible, the previous code keeps working after a rollback of code alone.

## 28. How to update or redeploy

- **Normal change:** branch → pull request → CI green → merge. That's the deployment.
- **Redeploy the same code** (e.g. after changing an environment variable in Vercel): GitHub → Actions
  → **Deploy** → Run workflow (on `main`), or re-run the latest run (the migrations step finds nothing
  to apply). Not Vercel's Redeploy or Promote buttons, which skip the backup and the migrations.
- **Dependencies:** Dependabot opens weekly pull requests; merge them when CI is green. That merge,
  like any other, is what deploys them; never promote a Dependabot build by hand.

## 29. How to apply future database migrations safely

1. `supabase migration new <name>` and write the SQL; add a pgTAP test in
   `supabase/tests/database/`.
2. `npm run db:reset && supabase test db` locally; run the e2e suite.
3. **Expand, then contract:** add columns/tables first (nullable or with defaults), deploy code that
   uses them, and only in a later PR remove what the old code needed. Never rename or drop in the same
   PR as the code change.
4. New tables need `alter table … enable row level security;` (the baseline test fails otherwise) and
   no grants to `anon` / `authenticated`.
5. Open the PR: CI checks the migration is backward compatible ("Migration safety") and applies every
   migration to an empty database. After merge, `deploy.yml` backs up the database, shows the pending
   migrations (`--dry-run`) and applies them before deploying the code.
6. For large data changes, take a backup first (section 23).

## 30. How to verify Supabase RLS after changes

- Locally: `supabase test db` (the `security_baseline` test asserts RLS on every table, no
  `anon`/`authenticated` privileges on tables, sequences and functions, and default privileges).
- Against production, with the **publishable** key (it must be refused):

```bash
curl -s "https://<ref>.supabase.co/rest/v1/users?select=*" -H "apikey: <publishable key>"          # expect 401/permission denied, never rows
curl -s -X POST "https://<ref>.supabase.co/rest/v1/rpc/create_order" -H "apikey: <publishable key>" -H "content-type: application/json" -d '{}'   # expect permission denied
```

- Supabase Dashboard → Advisors → Security Advisor: no errors (RLS enabled with no policies is expected
  here and shows as "info").

## 31. How to rotate credentials and secrets

| Secret                                                                | Rotate at                                                                                                                                    | Then update                                        |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Supabase secret key                                                   | Supabase → Project Settings → API Keys → create a new secret key, then delete the old one                                                    | Vercel `SUPABASE_SECRET_KEY` → redeploy            |
| Supabase DB password                                                  | Supabase → Project Settings → Database → Reset password                                                                                      | GitHub secret `SUPABASE_DB_PASSWORD`               |
| Supabase access token (the maintainer's CLI only; CI doesn't use one) | Supabase → Account → Access Tokens: a scoped token with Project Settings, API Keys and API Key Secrets on Read is enough for `supabase link` | Wherever it is used (`supabase login`)             |
| Cloudinary                                                            | Cloudinary → Settings → API Keys → Generate; delete the old key                                                                              | Vercel `CLOUDINARY_API_KEY` / `_SECRET` → redeploy |
| Resend                                                                | Resend → API Keys → Create; delete the old                                                                                                   | Vercel `RESEND_API_KEY` → redeploy                 |
| Vercel token                                                          | Vercel → Account Settings → Tokens                                                                                                           | GitHub secret `VERCEL_TOKEN`                       |
| Admin passwords                                                       | the Change password page, or Supabase → Authentication → Users                                                                               | –                                                  |
| `IDEMPOTENCY_SECRET`                                                  | `openssl rand -base64 32` (quiet hours: a guest's retry within the day before loses its link, the order stays)                               | Vercel `IDEMPOTENCY_SECRET` → redeploy             |
| `EXPO_ACCESS_TOKEN`                                                   | expo.dev → Access tokens → create a new one, set it, redeploy, then revoke the old                                                           | Vercel `EXPO_ACCESS_TOKEN` → redeploy              |

Rotate immediately if a secret may have leaked (a commit, a log, a screenshot, someone leaving). CI's
gitleaks scan fails a PR that contains a secret.

## 32. How to verify SEO after deployment

- `curl -s https://www.bharawandihatti.com/robots.txt` and `/sitemap.xml`
- View source of a product page: one `<link rel="canonical">` on its slug, `og:*` tags, and two
  `application/ld+json` scripts (Product and BreadcrumbList)
- Google Rich Results Test (https://search.google.com/test/rich-results) on a product page and the home
  page; Schema Markup Validator (https://validator.schema.org)
- Google Search Console: verify the domain (DNS TXT), submit the sitemap, check "Pages" for indexing
  errors; Bing Webmaster Tools the same
- Check that `/cart` and `/admin/login` carry `noindex`

## 33. How to verify the production build

- Locally: `npm run build` (type-checks; fails on type errors), then `npm run start` with production
  variables in `.env.production.local` only if needed.
- In CI: the "Typecheck, lint, unit tests, build" job of `deploy.yml` and the Vercel build log.
- The deployed build: Vercel → Deployments → the deployment → "Source" matches the `main` commit, and
  the smoke job is green.

## 34. Common production issues and solutions

- **Stale prices or stock:** the storefront pages render per request (`force-dynamic`); if a page
  looks stale, it is the browser cache or the CDN serving an old deployment — hard refresh.
- **"This workbook is too large to import":** the import limit is 2 MB / 5,000 rows; split the file.
- **"Too many attempts…" for a real customer:** wait 15 minutes (failed logins) or clear their key
  (`delete from rate_limits where key like 'login-account:%'` clears all).
- **A deleted product is still in a cart:** the cart page and checkout show it as no longer available;
  the order is refused until it is removed.
- **Emails in spam:** complete SPF/DKIM/DMARC in Resend; use a `no-reply@` sender on the verified
  domain.
- **Build fails on Vercel but not locally:** Node 22, `npm ci` with the committed lockfile; the build
  log shows the type error.

## 35. Delivery charges and guest orders

Design and reasoning: `docs/DELIVERY_AND_GUEST_CHECKOUT.md`. Delivery is priced from the courier's
rate card (Leopards COD tariff) by the parcel's weight and the customer's city; customers can also
pick their order up from Outlet 1 for free. Nothing needs a key or an environment variable: the
rates live in the database (migrations `20261125000001` to `…003`, expand only).

- **Change the rates:** Admin → Store → **Delivery charges (Leopards)** (admins, the super admin and
  staff with the Delivery section). Each service (Express, Economy, Overland) has its weight slabs
  ("up to" and the price within the origin city and to other cities), the step above the last slab
  and its price, the fuel surcharge % and GST %. **Save delivery charges** applies from the next quote;
  placed orders keep the rates they were priced with (the order stores the whole rate card it used).
  "Example" works out a weight to a city with the rates on the page before saving.
- **Origin city, default weight, free delivery:** same page. Customers in the origin city (Sahiwal)
  get the local prices. A product without a weight counts the default weight (500 g) a piece. From the
  free-delivery amount the customer pays nothing (0 turns it off).
- **Products without a weight:** Admin → Products shows "N products have no weight" with **Show them**,
  and a "No weight" pill on each. Add the weight on the product form (per piece, and per pack for
  packs; per size for products with sizes) or in the workbook's `Weight (g)` / `Pack Weight (g)` columns.
- **A customer says the charge is wrong:** open the order: the delivery section shows the weight, the
  city, local or not, every service's base, fuel, GST and total, and which one was charged. Staff who
  may change orders can **Set the charge myself** (any amount, 0 too; the order records who) or go back
  to **Use the calculated charge**, and **Change delivery or pickup** (a delivery's charge is worked
  out again with today's rates). Not for orders paid online, delivered, cancelled or booked with the
  courier (cancel the booking first).
- **Pickup orders** are marked **Pickup** in Admin → Orders; they have no address, are never booked
  with the courier, and the customer pays at the shop. The checkout shows Outlet 1's address, its map
  link and the opening hours.
- **Orders placed before this change** keep their fixed or distance charge, pin and urgent option; a
  charge "to be confirmed" is still set on the order page.
- **Sending an order to the rider:** the order page's **Share on WhatsApp** opens WhatsApp with the
  delivery details (pick the rider's chat); **Copy message** copies the same text. Courier parcels are
  booked from the same page (`docs/COURIER.md`).
- **Booking with Leopards** (`docs/COURIER.md`): needs `LEOPARDS_API_KEY`, `LEOPARDS_API_PASSWORD` and
  `LEOPARDS_ENV=production` in Vercel Production (test on your computer first: `docs/COURIER.md`, "Testing on
  your computer with the live Leopards account"). Staff **Book on Leopards**
  from the order page; or Store → Delivery charges → **Leopards booking** books every delivery order once
  it is Approved (WhatsApp Confirm, online payment or staff; off by default), with Leopards' name for each service (Express starts `overnight`;
  Economy and Overland blank until Leopards gives theirs). A booking never holds an order up: the
  order page's Courier card shows **Needs attention** (fix it, then **Book now** or **Retry**) or **Not
  booked yet** (the daily cron tries it again, 3 tries in all). Never two bookings for one order: the
  site asks Leopards for one under the order's reference before booking it again.
- **Order tracking** (`docs/COURIER.md`, "Tracking"): after a booking the customer gets the tracking
  number on WhatsApp (template `order_tracking`, `docs/WHATSAPP.md`: submit it for approval), `/track`
  shows where the parcel is, and orders move to On the way and Delivered by themselves. Set
  `COURIER_ALERT_EMAIL_TO` in Vercel (failed bookings and returned parcels are emailed there), and once,
  in the production Supabase SQL Editor, the two Vault secrets for the 30-minute sync (`docs/COURIER.md`,
  "Setting it live", step 7).
- **Guest orders** are marked **Guest** in Admin → Orders, with the phone number; the order page
  shows the name, phone, email if given, and the city and address (none for a pickup). No customer account is created; the list has no search, so to
  find a guest's orders by phone use SQL:
  `select o.id, o.created_at from orders o join shipping_addresses s on s.order_id = o.id where o.user_id is null and s.phone = '03XXXXXXXXX'`
  (phones are stored as `03XXXXXXXXX`).
- **A guest lost their order link:** the link's secret is stored only as a hash, so it can't be
  resent. Look the order up in the admin and confirm it by phone.
- **Guest limits:** 10 guest orders an hour per network (on top of the 30 per hour for all orders)
  and 5 placed orders a day per phone number; both answer "Too many orders from this phone number or
  network…". To lift a phone's limit early: `delete from rate_limits where key like 'guest-order-phone:%'`
  (clears every phone's count).
- **Turn guest checkout off:** revert the checkout commit and deploy; the database changes stay
  compatible (they only relax `orders.user_id` and `shipping_addresses.email`).

## 36. Minimum order amount

Online orders (a customer's or a guest's) can be held to a minimum amount of items. It starts at 0 (no
minimum); migration `20261010000001_minimum_order.sql` adds `store_settings.minimum_order_amount` and
applies on the merge to `main` like any other (expand only: the code already live never reads it).

- **Set it:** Admin → Settings → **Orders** → "Minimum order amount (₨)", **Save minimum order**. Whole
  rupees; 0 turns it off. Admins and the super admin only (stock managers don't see Settings, and the API
  refuses them). It applies from the next quote; placed orders are unchanged.
- **What counts:** the items' subtotal as the server prices it: discounted prices, packs at their pack
  price, every size. Delivery charges never count. A browser can't get around it: the server refuses an
  order below it ("The minimum order is ₨… (items, before delivery). Add ₨… more to place your order.").
- **Where customers see it:** the cart and checkout show the minimum and how much more to add, and
  hold "Proceed to checkout" / "Place order" until the items reach it.
- **Phone orders** entered under Admin → Orders → **New manual order** are not held to it; the page
  notes when an order is below it.
- **Turn it off:** set it to 0 and save.

## 37. Delivery times and days off

Migration `20261019000001_delivery_schedule.sql` adds the schedule to `store_settings` (expand only):
`delivery_slots` (default: the old 11:00–12:00 and 15:00–16:00), `delivery_lead_minutes` (default 60),
`closed_weekdays`, `closure_dates` and `weekly_closure_message` (none by default). Until the admin
changes them the shop behaves as before. All times and dates are Sahiwal time (Asia/Karachi), whatever
the server's or the customer's clock says.

- **Delivery times:** Admin → Store → **Delivery times**. Each slot has a start, an end and "Offered";
  slots can't overlap and at least one must be offered. "Customers must order at least N minutes before
  a slot starts" (0–1440) is the cutoff. Save applies at once; placed orders keep their time.
- **Days off:** Admin → Store → **Days off**. Weekly days (e.g. every Friday) with an optional message,
  and single dates with an optional reason. On a day off the website shows a notice, the cart and
  checkout hold, and the server refuses online orders (also from old pages or direct requests). Phone
  orders under **New manual order** still go through. Delivery times never fall on a day off.
- **Check it:** `GET /api/ordering` answers `{open, message, today, options…}` as customers see it now.
- **Never set** `STORE_CLOCK_TIME` in production: it only fixes the time of day on the test stack.

## 38. Delivery or pickup, cities, saved addresses

Checkout offers **Delivery** (by courier, anywhere in Pakistan, "within 7 days", no delivery time) and
**Pickup from shop** (Outlet 1, Urdu Bazar). Urgent delivery, city zones, the map pin, the place search
and "Use my current location" were removed by the courier-rates change; their columns stay for older
orders (expand only).

- **City:** customers choose it from Leopards' own city list (the cities Leopards delivers to, by its
  names; served to the app as `GET /api/cities`; `docs/COURIER.md`, "Cities"). A delivery needs a city
  from the list and an address; the server refuses either missing. The list is refreshed from Leopards
  every night and by Store → Delivery charges → **Update Leopards cities**; there is no list of our own
  to edit. **After the deploy that brings it (migration 20261201000001), press Update Leopards cities
  once** (Leopards' keys must be set in Vercel): until the first refresh, checkout offers pickup only
  ("Delivery is not available right now, please choose Pickup."). A failed refresh keeps the saved list.
- **Saved addresses:** logged-in customers tick "Save this address to my account" at checkout (at most
  five, with their city); they pick or remove them on the next checkout. An address saved before cities
  existed asks for its city, which is saved with the order. Stored in `user_addresses` (RLS on,
  server-only).
- **Delivery times** (section 37) are now chosen only on staff's phone orders; online orders read
  "Normal delivery (within 7 days)" or "Pickup from shop".
- **Google Maps** keys are no longer used: delete `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`,
  `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` and `GOOGLE_MAPS_SERVER_API_KEY` from Vercel, and
  `DELIVERY_STANDARD_CHARGE` too. The contact page's map and the outlets' "Open in Google Maps" links
  need no key.

## 39. WhatsApp order confirmation

Set-up (the template with its four variables, where each credential comes from, Coexistence for the shop's
existing WhatsApp Business app number, and the Settings check): `docs/WHATSAPP.md`.

Migration `20261115000006_whatsapp_confirmation.sql` (expand only). After a customer's or a guest's
order, the server sends a WhatsApp template message to the order's phone number with one **Confirm**
button (since milestone M0e; the older template also had Cancel). Confirm turns the order from Pending
to **Approved**; an order nobody confirms stays Pending for staff to call. Staff's phone orders are
placed as Approved and get no message. Until the four `WHATSAPP_*` variables are set nothing is sent and the admin approves
orders by hand as before. Migration `20261116000003_whatsapp_send_log.sql` keeps what happened to each
message on the order (the reason it failed, the tries, Meta's delivery report).

Sending needs `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_APP_SECRET`;
`WHATSAPP_VERIFY_TOKEN` is only for the webhook's set-up check. `GET /api/settings` answers
`"whatsappConfirmation": true` once they are set in the running deployment: check it after every change.

Set-up (once, by the shop's Meta Business account owner):

1. **Meta Business** account (business.facebook.com) and a **Meta app** of type Business with the
   **WhatsApp** product (developers.facebook.com).
2. **Phone number:** add the number that sends the messages (WhatsApp → API Setup) and verify it. A
   number on the Cloud API can't also be used in the normal WhatsApp app unless WhatsApp Business app
   "coexistence" is used; a second number is the simple choice. Note its **Phone number ID**.
3. **Template:** WhatsApp Manager → Message templates → Create, exactly as `docs/WHATSAPP.md` shows it:
   category **Utility**, name `order_confirmation_v2` (the code's default: leave
   `WHATSAPP_TEMPLATE_NAME` unset), language English, the body with its four variables, and one **Quick
   reply** button, `Confirm`. Note the language **code** WhatsApp Manager shows for it (`en` or `en_US`)
   and set `WHATSAPP_TEMPLATE_LANG` to exactly that. Wait for approval.
4. **Token:** Business Settings → System users → add an admin system user, assign the app and the
   WhatsApp account, generate a token with `whatsapp_business_messaging` (and
   `whatsapp_business_management`), no expiry. That is `WHATSAPP_TOKEN`.
5. **App secret:** App settings → Basic → App secret: `WHATSAPP_APP_SECRET` (the webhook's signatures).
6. **Webhook:** WhatsApp → Configuration → Edit: callback URL `https://<site>/api/whatsapp/webhook`,
   verify token = `WHATSAPP_VERIFY_TOKEN` (any long random string you choose). Verify and save, then
   subscribe to the **messages** field (it carries both the taps and the delivery reports).
7. **Live mode and payment:** switch the app to Live (App settings → Basic needs a privacy policy URL:
   `https://<site>/privacy-policy`) and add a payment method to the WhatsApp account. In development
   mode Meta only delivers to the up to 5 numbers listed under API Setup → To (error 131030 otherwise).
8. Set the variables in Vercel (**Production** environment) and **redeploy** (a variable reaches only
   deployments made after it is saved). Check `https://<site>/api/settings` says
   `"whatsappConfirmation": true`. Place a test order with your own mobile: the message arrives,
   Confirm makes the order Approved in Admin → Orders.

Notes: Meta charges per template message (utility rates for Pakistan); the replies to a tap are free
inside the 24-hour window. Each button carries a payload signed with a key derived from the app secret,
the webhook checks Meta's `X-Hub-Signature-256`, and only a tap from the order's own number counts.
Admin → Orders → the order shows "WhatsApp confirmation: Sent / Delivered / Read / Confirmed / Couldn't
be sent" (older orders may also say Cancel tapped), Meta's reason when it failed, the number of tries, and **Resend
confirmation** (while the order is pending and the customer hasn't answered). To turn it off, remove
`WHATSAPP_TOKEN` and redeploy.

**When messages don't arrive**, the order page (and the Vercel logs, lines starting `WhatsApp:`) say why:

| What you see                                   | Cause                                                           | Fix                                                                   |
| ---------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------- |
| No WhatsApp row; `whatsappConfirmation: false` | the variables aren't set in this deployment                     | set them for Production, redeploy                                     |
| `Meta error 132001`                            | template name or language code doesn't match an approved one    | fix `WHATSAPP_TEMPLATE_NAME` / `_LANG`, or wait for approval          |
| `Meta error 132000` / `132012`                 | the template's variables or buttons differ                      | 4 body variables and 1 quick reply (Confirm): `order_confirmation_v2` |
| `Meta error 190`                               | the token expired (the 24-hour API Setup token) or was revoked  | a System User token with no expiry                                    |
| `Meta error 131030`                            | the app is in development and the number isn't a test recipient | add it under API Setup → To, or go Live                               |
| `Meta error 131026` (after "Sent")             | the number isn't on WhatsApp, or can't receive it               | call the customer                                                     |
| `Meta error 131042`                            | no payment method on the WhatsApp account                       | add one in WhatsApp Manager                                           |
| Phone isn't a Pakistani mobile                 | the order's number is a landline or foreign                     | call the customer                                                     |

Meta's own outages and rate limits (HTTP 5xx, codes 1, 2, 4, 130429, 131000, 131016, 131056) are tried
again up to 3 times; anything else is stored at once and waits for the fix and a resend.

**Switching to the one-button template (milestone M0e)**, once, in this order:

1. Submit `order_confirmation_v2` (docs/WHATSAPP.md) and wait until WhatsApp Manager shows it
   **APPROVED**. Keep `order_confirmation` (the older two-button template): a rollback sends it.
2. Check that `WHATSAPP_BUSINESS_ACCOUNT_ID` is set (the Settings check reads the template with it).
3. In Vercel Production, if `WHATSAPP_TEMPLATE_NAME` is `order_confirmation`, delete it: the code live
   before M0e uses that name by default, so nothing changes yet, and each deployment then sends the
   template its code was written for.
4. Call the customers of pending orders whose confirmation is still unanswered: from the switch on, a
   Cancel tap on their older message does nothing and gets no reply.
5. Deploy the M0e change. Then Admin → Store → Settings → WhatsApp confirmations must show Ready with
   `APPROVED in en · 4 variables · 1 button`; place a test order with your own mobile and tap Confirm.
6. If anything is wrong, roll back (`rollback.yml`): the older deployment sends `order_confirmation`.
   Delete that template in WhatsApp Manager only a week or more after the switch.

## 40. Mobile app support and error reports

The customer app for iOS and Android calls the same `/api/*` routes as the website. For it the server
also has (the app's contract, milestone M0a):

- **`GET /api/me`**: the logged-in customer's profile, as the login answers it (401 otherwise).
- **`GET /api/app/config?platform=ios|android&version=1.2.0`**: the update prompts from the `APP_*`
  variables (section 3), and switches the app reads: `flags.onlinePayments` (PayFast on),
  `flags.courierTracking` (a courier set up), `flags.push` (push notifications set up: `EXPO_ACCESS_TOKEN`), the
  shop's phone and WhatsApp, and the help pages' addresses. A platform or version the app never sends is
  a 422.
- **At most 100 per page** on `/api/products` and `/api/orders` without an admin token; the admin pages
  send theirs and keep their sizes.
- **App request logs:** every API request carrying `X-App-Platform` logs one line
  `[app] {"platform":"ios","version":"1.2.0","method":"GET","path":"/api/orders/:id"}` (`proxy.ts`; no
  query, token or address). Before an old route is retired, check in the Vercel logs that no supported
  app version still calls it. An order placed with the header sends Meta no Conversions API Purchase.

**Releasing an app version:** set `APP_<IOS|ANDROID>_LATEST_VERSION` to it once it is live in the store
(the app then suggests the update). Raise `APP_<IOS|ANDROID>_MINIMUM_VERSION` only for a critical security
fix or a breaking API change, and never to a version released less than 90 days ago except for security.
A redeploy is needed after changing them (Vercel reads variables at deploy).

**Error reports (Sentry):** with `SENTRY_DSN` set, the server's errors go to Sentry
(`lib/server/sentry.ts`, loaded by `instrumentation.ts`). Server only: no browser script, so the CSP is
unchanged, and no source maps are uploaded (stack traces point at the built files). No personal data:
the SDK collects no user, cookies, headers, bodies or query strings, and every event has emails, phone
numbers and tokens blanked. In Sentry, also turn on Data Scrubber and "Prevent Storing of IP Addresses"
(the privacy policy says Sentry is set not to store the app's IP addresses, so keep it on),
and an alert that emails the owner for new and regressed issues. Without the DSN nothing is sent and the
SDK isn't loaded.

**Order integrity (milestone M0b):**

- **Safe retries.** The app sends an `Idempotency-Key` (a UUID v4) with `POST /api/orders` and
  `POST /api/payments/start`, the same one on every retry of a tap. The first answer is kept a day in
  `order_requests` and given again (`Idempotent-Replayed: true`): no second order, payment attempt or
  WhatsApp message. A key still being worked on answers 409 `idempotency_in_progress`, the same key with
  another body 422 `idempotency_mismatch`, a malformed key 400. A guest's order link is kept only
  encrypted with `IDEMPOTENCY_SECRET` (section 3); without it the header is ignored and the log says so
  once (`[idempotency] IDEMPOTENCY_SECRET is not set`). Vercel Cron `/api/cron/idempotency-expire` (daily,
  `CRON_SECRET`) deletes claims older than a day. The website sends no key, so it works as before.
- **Phone required, email optional.** A logged-in customer's order needs a name, a Pakistani mobile
  (stored `03XXXXXXXXX`) and an address; the email is optional, as for guests.
- **Delivered is final.** A delivered order's status, payment method, delivery time, amounts and delivery
  charge, option and pin never change: the API answers 422 "This order is delivered, so it can't be
  changed.", the database trigger `orders_delivered_final` refuses it to anyone (also the SQL editor), and
  the admin's status select is disabled. To correct one by hand, drop the trigger in a transaction, fix the
  row and recreate it (migration 20261123000001 holds both statements).

**Account closing (milestone M0c):**

- **What it does.** A customer closes their own account with their password: `DELETE /api/account` (the
  app's "Delete my account") or the page `/account/delete` (email or phone, and the password: the account
  deletion URL for Google Play's Data safety form). It is **disabled, not deleted** (the owner's decision):
  `close_customer_account` (migration 20261123000003) sets `users.disabled_at`, gives the account a
  placeholder email `disabled-<id>-<random>@<AUTH_INTERNAL_EMAIL_DOMAIN>` and clears its phone and
  `auth_email`, in one statement; the server then ends every session of the account and moves its Supabase
  Auth login to the same placeholder and bans it (`lib/server/backend/accounts.ts`). Its tokens stop at
  once, the old email or phone logs in to nothing and gets no reset email, a reset link sent before
  closing resets nothing, and the same email and phone can register a **new** account, which sees none of
  the old orders.
- **What stays:** the name, the saved addresses and every order with the details given with it. Staff
  see the orders as before; the admin's order page says "Account closed" with the date instead of the
  placeholder email. There is **no way back** and no retention period.
- **Limits:** 10 attempts an hour per address, shared with changing and resetting passwords. A wrong
  password is a 401 with "Password is incorrect".
- **Closed accounts** (SQL editor, read only): `select id, name, disabled_at from public.users where
disabled_at is not null order by disabled_at desc;`. If the ban or the Auth email change failed, the
  log says `[accounts] the login of a closed account could not be freed and banned`; the account is
  closed anyway (its row refuses every token and login).

**Push notifications (milestone M0d; docs/PUSH.md):**

- **What is sent.** The app registers its Expo push token (`POST /api/push/devices`; `DELETE
/api/push/devices/{token}` stops it). Five order updates reach the customer's phones, each once: placed
  (cash on delivery at once, online orders once paid), confirmed, on the way (with the tracking number
  once booked), delivered, and the delivery charge set by staff. Guests get theirs for the orders the app
  proved with the guest token. No marketing, no quiet hours. Closing an account removes its phones.
- **Set-up.** `EXPO_ACCESS_TOKEN` (an Expo access token with push permission; section 3 lists it) in
  Vercel Production, then redeploy. Without it nothing is sent, the log says `Push: order notifications are
off (EXPO_ACCESS_TOKEN is not set).` once, and `flags.push` stays false. `PUSH_API_BASE` is the test
  stack's mock only and turns push off on production.
- **Receipts.** `/api/cron/push-receipts` (Supabase `pg_cron` every 30 minutes through `run_push_receipts`,
  migration 20261204000002, with the same Vault secrets as the courier sync; Vercel Cron daily) reads
  Expo's receipts and deletes the phones Expo reports as `DeviceNotRegistered`.
- **Checking it** (SQL editor, read only): `select event, status, error, created_at from
public.push_messages order by id desc limit 50;`. Tokens are logged masked (`ExponentPushToken[abcd…]`).

**Links that open the app (milestone M0f):**

- **iOS (universal links):** `/.well-known/apple-app-site-association` lists the app's deep links
  (`lib/server/app-links.ts`: home, `/products` and products, categories, brands, order confirmations,
  `/reset-password`, cart, wishlist, my orders, contact) for the app `<APPLE_TEAM_ID>.pk.bdh.app`. Set
  `APPLE_TEAM_ID` (section 3) in Vercel Production, then redeploy: until then it answers 404.
- **Android (App Links):** `public/.well-known/assetlinks.json` lists the SHA-256 fingerprints of the
  certificates that sign the app (package `pk.bdh.app`, relation
  `delegate_permission/common.handle_all_urls`). It is `[]` until they exist. Add, in `AA:BB:…` form, the
  upload key's (`eas credentials -p android` → the keystore's SHA-256; it signs internal builds) and,
  after the first upload to Play, the app signing key's (Play Console → the app → Test and release → App
  integrity → App signing). They are public: commit them, then merge and deploy.
- **One address:** associate the app with the canonical host only (`NEXT_PUBLIC_SITE_URL`, the one in
  reset emails). Apple and Google never follow a redirect, so a host that redirects (for example the bare
  domain to `www`) can't hold the files.
- **The reset email** already links to `<site>/reset-password?token=…`, which then opens the app. Keep
  Resend's click tracking off for the sending domain: it would wrap the link in a tracking address, which
  opens the browser instead.
- **Check after deploying:** `curl -sI https://<host>/.well-known/apple-app-site-association` (200,
  `application/json`, no redirect), Apple's CDN copy at
  `https://app-site-association.cdn-apple.com/a/v1/<host>` (it refreshes within a day or so), and
  `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://<host>&relation=delegate_permission/common.handle_all_urls`.
  On phones: tap a product link and the reset email's link in Mail or Gmail with the app installed.
