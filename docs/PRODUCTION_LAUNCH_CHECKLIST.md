# Production launch checklist

Tick each item on launch day. Details for every step: `docs/PRODUCTION_DEPLOYMENT_GUIDE.md` (section
numbers in brackets).

## Security

- [ ] Security audit fixes merged (`docs/SECURITY_AUDIT.md`: S1–S11 fixed, S12 accepted)
- [ ] `npm audit --omit=dev --audit-level=high` passes (only the documented exceljs→uuid Moderate remains)
- [ ] Security headers present on the live site (CSP, HSTS, X-Frame-Options, nosniff) [24]
- [ ] Rate limiting works live: 11 wrong passwords on a test account → "Too many attempts…" [25]
- [ ] `RATE_LIMIT_IP_SCALE` is **not** set in Vercel

## Git and secrets

- [ ] gitleaks scan of the whole history: no leaks (CI "Dependency audit and secret scan")
- [ ] `.gitignore` covers `.env*`, `.vercel`, `/tmp/`; `git ls-files | grep -i env` shows only `.env.example`
- [ ] `.env.example` holds placeholders only
- [ ] `.env.production.local` deleted from the maintainer's machine after the setup
- [ ] Every key is BDH's own (Supabase, Cloudinary, Resend, ORS, Meta): none shared with another store

## Accounts and roles

- [ ] Super admin created; can open Deleted items and restore [6, 22]
- [ ] Regular admin created; has no Deleted items menu, and `/api/admin/archive/*` answers 403
- [ ] Both passwords stored in a password manager (never in Git, docs or chat history kept elsewhere)
- [ ] No seeded/test accounts exist in production (`owner`, `superadmin`… are local only)

## Soft delete

- [ ] Deleting a product hides it from the shop, search, category pages, the sitemap and carts; the row stays
- [ ] Deleting a category with products is refused; an empty one is archived
- [ ] Super admin restores both; a product waits for its archived category

## Storefront behaviour

- [ ] Colors: with no choice made, the first configured color is used through cart, checkout and order
- [ ] Sizes: the customer must pick one ("Please select a size…")
- [ ] Single piece and pack prices and stock match between card modal, product page, cart and checkout

## SEO

- [ ] `/robots.txt` allows the shop, disallows admin/API/private pages, names `https://www.example.com/sitemap.xml` [19]
- [ ] `/sitemap.xml` lists home, products, categories, contact; no private pages [18]
- [ ] Product page: canonical on its slug, Product + BreadcrumbList JSON-LD valid in the Rich Results Test [32]
- [ ] Home: Store + WebSite JSON-LD valid
- [ ] `/cart`, `/checkout`, `/login`, `/admin/login` carry `noindex`
- [ ] Google Search Console and Bing Webmaster Tools: domain verified, sitemap submitted

## Supabase

- [ ] Project in `ap-south-1`; migrations applied (`supabase migration list --linked` shows all) [5, 6]
- [ ] No seed data in production; `store_settings` row present
- [ ] RLS on every table; publishable-key probes refused [30]
- [ ] Security Advisor: no errors
- [ ] Auth: sign-ups off, site URL and redirect URL on the domain, 8-char passwords, refresh rotation on, recovery expiry 7200 s [9]
- [ ] No Storage buckets [8]
- [ ] Backups: plan's daily backups confirmed; PITR decided [23]

## Vercel

- [ ] Project linked to the GitHub repo; framework Next.js; root `./`; Node 22 [10]
- [ ] Production environment variables set (section 3 list); Preview has no production secrets or database keys [11]
- [ ] `vercel.json` has `git.deploymentEnabled.main: false`: pushing a branch makes a preview, merging into `main` makes no Git deployment [10]
- [ ] Nobody uses Promote / Redeploy on the Vercel dashboard to ship code; retries are "Re-run all jobs" on the Deploy workflow, going back is the Rollback workflow [28]
- [ ] `vercel.json`: region `bom1`; production comes only from the Deploy workflow (`docs/CICD.md` 3.7)
- [ ] Production build succeeds [33]
- [ ] After launch is confirmed: remove `RAILS_API_URL` and `NEXT_PUBLIC_API_URL`, and take `RESEND_API_KEY` off Preview and Development [11]

## Environment variables

- [ ] `NEXT_PUBLIC_SITE_URL=https://www.example.com`
- [ ] Supabase URL, publishable key, secret key
- [ ] Cloudinary cloud name, key, secret; `CLOUDINARY_FOLDER=bdh/production`
- [ ] `RESEND_API_KEY`, `EMAIL_FROM` (verified domain), `CONTACT_EMAIL_TO`
- [ ] `DELIVERY_STANDARD_CHARGE`
- [ ] No "Missing environment variables" line in the Vercel runtime logs

## Domain and HTTPS

- [ ] `www.example.com` primary, apex redirects to `www` [14]
- [ ] DNS records point at Vercel; any `google-site-verification` TXT record kept [15]
- [ ] HTTPS certificate issued; `http://` redirects to `https://`
- [ ] Resend domain verified (SPF, DKIM, DMARC)

## CI/CD and automatic deployment

- [ ] GitHub environment `production` limited to `main`, with the 8 secrets of `docs/CICD.md` (3.10); repository variables `SITE_URL`, `NOTIFY_EMAIL_FROM`, `NOTIFY_EMAIL_TO` (3.11)
- [ ] Branch protection on `main`: PR required, the 5 CI checks required, up to date, no force pushes (`docs/CICD.md` 3.12)
- [ ] A pull request shows the 5 checks green and a Vercel preview
- [ ] Merging into `main` runs `deploy.yml`: checks → backup → migrate → deploy → smoke → notify, all green, with the deploy email
- [ ] One deliberate run of `rollback.yml`, then forward again (`docs/CICD.md`, section 6)
- [ ] A migration-only change reaches production through the same flow (`supabase db push` in the log)

## Final production testing

- [ ] Customer flow end to end, with a cash-on-delivery test order (cancel it in the admin afterwards) [25]
- [ ] Password reset and contact emails arrive
- [ ] Admin: product with image, edit, delete, restore; import/export round trip
- [ ] No console errors on the main pages

## Monitoring

- [ ] Vercel Analytics and Speed Insights receiving data
- [ ] Someone watches the Actions emails (failed runs) and Vercel's deployment notifications
- [ ] `/api/health` added to an uptime monitor (e.g. every 5 minutes)
