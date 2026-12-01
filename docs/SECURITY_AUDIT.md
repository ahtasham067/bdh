# Security audit and remediation

Production-readiness audit of the Bharawan Di Hatti store: the Next.js 16 app with its in-process backend
(`lib/server/backend/`), the Supabase database and Auth, Cloudinary images and Resend email. Audited on
2026-09-29 by reading the code, querying the local database's privileges, running `npm audit` and
`gitleaks`, and trying each finding against the running app. Every fix below is covered by a test
(Jest, pgTAP or Playwright) and was re-verified after it was made.

## Summary

| Severity      | Found                                     | Fixed                  | Remaining                |
| ------------- | ----------------------------------------- | ---------------------- | ------------------------ |
| Critical      | 0 (1 from a dependency, counted under S2) | –                      | 0                        |
| High          | 3                                         | 3                      | 0                        |
| Medium        | 3                                         | 3                      | 0                        |
| Low           | 6                                         | 5                      | 1 accepted (S12)         |
| Configuration | 1                                         | done in the deployment | see the launch checklist |

## What was verified sound (no change needed)

- **Database access.** All public tables (now 11, with `rate_limits`) have row level security with no policies,
  and `anon` / `authenticated` have no table, sequence or function privileges; views are
  `security_invoker`; default privileges revoke `anon` / `authenticated` for objects created later.
  The browser never talks to Supabase: only the server does, with the secret key. Checked in pgTAP
  (`security_baseline`, `production_hardening`).
- **Secrets in the browser.** No `NEXT_PUBLIC_` variable holds a secret; `SUPABASE_SECRET_KEY` and
  the other keys are read in server-only modules (`import 'server-only'`).
- **Authentication.** Access tokens are verified with Supabase `getClaims`; the role and the account
  are loaded from the database on every request (`lib/server/backend/auth.ts`), so a deleted account
  or a changed role applies at once. `app_metadata` can't be written by users.
- **Authorization.** Every write and every admin read checks the role on the server (`requireAdmin`,
  `authorize()` with the `RULES` matrix); the admin UI only mirrors it.
- **IDOR.** Customers see only their own orders (`orders.index` / `show` filter by the signed-in user;
  covered by e2e "another customer cannot open that order"); order creation ignores any user id sent.
- **Prices and stock.** The server prices every cart and order from the catalog (`pricing.ts`,
  `quoteItems`) and `create_order` locks and checks stock; client prices, totals and quantities are not
  trusted (e2e "the server refuses tampered carts").
- **Injection.** Database access is through PostgREST filters and parameterized SQL functions; no
  string-built SQL. `ilike` search terms are passed as values.
- **XSS.** React escapes output; the only raw HTML is JSON-LD (escaped `<`) and a shadcn chart style
  (static). Email HTML escapes user input.
- **CSRF.** Authentication uses bearer tokens from the browser's storage, not cookies, so a cross-site
  request carries no credentials.
- **Errors.** Backend 500s are generic (`{status: 500, error: "Internal Server Error"}`) with the
  detail in the server log; the browser turns every failure into a message for people
  (`lib/client/errors.ts`).
- **Uploads.** Image type is checked by magic bytes against an allow-list (no SVG), and stored on
  Cloudinary under random names.
- **Password reset.** Single-use Supabase recovery tokens; the same answer whether or not the account
  exists.
- **Git history.** `gitleaks` over all 67 commits on every ref: no leaks (see "Git and secrets").
- **Webhooks, online payments:** none (cash on delivery).

## Findings

### S1 — High — Product costs exposed to anyone (fixed)

- **Where:** `lib/server/backend/serializers.ts` (`productJson`, `productSizeJson`), used by
  `GET /api/products`, `/api/products/:id`, `/by-slug/:slug`, `/:id/related`, search; and the unused
  legacy routes `app/api/admin/products/route.ts` and `app/api/admin/products/[id]/route.ts`, which
  had no login check at all (and returned backend messages with a 500).
- **Risk:** `purchasingPrice` (what the shop pays) of every product and size was public: competitors
  and customers could read the shop's margins.
- **Exploit:** `curl https://…/api/products?perPage=1000` listed every cost.
- **Fix:** the serializers add `purchasingPrice` only for admins (`withCost`, from the controllers);
  the two unused legacy routes were deleted. Parity declares F-13.
- **Scope:** production. **Impact:** none for customers; the admin still gets costs (e2e
  `security-seo.spec.ts`).

### S2 — High — Vulnerable dependencies, one Critical (fixed)

- **Where:** `next@16.0.10` (Critical: HTTP request deserialization DoS with React Server Components;
  Image Optimizer DoS), plus High/Moderate transitive advisories (lodash, minimatch, brace-expansion,
  nodemailer and mailparser through `resend`, postcss, sharp, nanoid, browserslist).
- **Risk:** remote denial of service of the whole site; the transitive ones are mostly build-time.
- **Fix:** `next` 16.3.7, `react` / `react-dom` 19.2.8, `resend` 6.30, then `npm audit fix`.
  `npm audit --omit=dev` now reports **0 Critical, 0 High**, 2 Moderate.
- **Accepted:** `exceljs@4.4.0` → `uuid` (Moderate, missing bounds check when a `buf` argument is
  passed). The only "fix" downgrades exceljs a major version; exceljs never passes `buf`. Revisit when
  exceljs updates. CI fails on any High/Critical (`npm audit --audit-level=high`).

### S3 — High — No brute-force or abuse protection (fixed)

- **Where:** `app/api/auth/user-login`, `app/api/admin/login`, `user-register`, `forgot-password`,
  `reset-password`, `change-password`, `app/api/contact`, `POST app/api/orders`.
- **Risk / exploit:** unlimited password guessing against customers and admins (6-character
  passwords); flooding a person's inbox with reset emails; using the contact form to spam the shop and
  exhaust the Resend quota; scripted fake cash-on-delivery orders holding stock.
- **Fix:** a Postgres-backed limiter shared by every serverless instance
  (`public.rate_limits`, `rate_limit_hit` / `_blocked` / `_clear` in
  `20261001000001_production_hardening.sql`; `lib/server/rate-limit.ts`). Keys hold a SHA-256 of the
  IP or account, never the value. Limits: login 30/15 min per IP and 10 failed attempts/15 min per
  account (cleared by a successful login); register 10/h per IP; reset request 5/h per IP and 3/h per
  email; reset and change password 10/h per IP; contact 5/h per IP; orders 30/h per IP and 20/h per
  session (admin manual orders exempt; the backend refuses `adminCreated` from non-admins). The answer
  is a 429 with `Retry-After` and "Too many attempts. Please wait a few minutes and try again." A
  database error lets the request through (logged), so the limiter never takes the site down.
- **Scope:** production. **Impact:** none for normal use (e2e: the 11th wrong password is refused,
  other accounts unaffected).
- Also removed: `app/api/auth/login`, an unused second admin login that set a cookie nothing read and
  that the limiter wouldn't cover.

### S4 — Medium — No security headers (fixed)

- **Where:** `next.config.mjs` (none were set; `X-Powered-By` was sent).
- **Risk:** clickjacking of the admin, MIME sniffing, no HTTPS pinning, and no second line of defence
  against injected scripts stealing the tokens in `localStorage` (S12).
- **Fix:** on every route: a Content-Security-Policy (`default-src 'self'`; scripts and styles from the
  site only, inline allowed because Next's App Router bootstraps inline; images from any https host;
  frames only Google Maps; `connect-src 'self'`; `frame-ancestors 'none'`; `object-src 'none'`;
  `base-uri` and `form-action 'self'`), HSTS (2 years, preload), `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a
  Permissions-Policy, and `poweredByHeader: false`. `next dev` additionally gets `'unsafe-eval'` and
  websockets for fast refresh (never in production builds).
- **Trade-off:** `'unsafe-inline'` scripts; nonces would make every page dynamic and uncacheable.
  `connect-src 'self'` still stops an injected script from sending tokens elsewhere with `fetch`.
- **Later change (Meta Pixel):** `script-src` also allows `https://connect.facebook.net` (the Pixel's
  script) and `connect-src` also allows `https://www.facebook.com` and `https://connect.facebook.net`
  (its events). An injected script could therefore also send data to Meta's event endpoint, which adds
  little: `img-src https:` already lets it send data to any host in an image address.

### S5 — Medium — Hardcoded URLs and emails; reset emails fail in production (fixed)

- **Where:** `app/api/auth/forgot-password/route.ts` (reset link fell back to `http://localhost:3000`;
  sender `onboarding@resend.dev`), `app/api/contact/route.ts` (a personal Gmail as recipient; the same
  sandbox sender), `lib/seo.ts` and `app/sitemap.ts` (hardcoded domain).
- **Risk:** without `FRONTEND_URL` set, reset links pointed at `localhost`; Resend's sandbox sender only
  delivers to the account owner, so customers never received reset emails.
- **Fix:** `lib/site.ts` (`NEXT_PUBLIC_SITE_URL`, else Vercel's production domain over https, else
  localhost in development only) for every absolute URL; `lib/server/email.ts` with `EMAIL_FROM` (a
  sender on a domain verified in Resend) and `CONTACT_EMAIL_TO`. `instrumentation.ts` logs missing
  production variables by name.

### S6 — Medium — Admin and private pages indexable (fixed)

- **Where:** the root layout's metadata applied to every page without its own: `index, follow` and a
  canonical pointing at the homepage, including `/admin/*`, cart, checkout, orders and the account
  pages. There was no `robots.txt`, and the sitemap listed cart, checkout, login and orders.
- **Risk:** private URLs in search results; wrong canonicals.
- **Fix:** `app/admin/layout.tsx` (`noindex, nofollow`); each private page exports `noindex, follow`;
  `app/robots.ts` disallows `/admin`, `/api/` and the private pages (and everything on preview
  deployments); the sitemap lists public pages only.

### S7 — Low — Upload limit above the platform limit (fixed)

- **Where:** `lib/server/backend/images.ts` (5 MB) on Vercel, which refuses request bodies over
  4.5 MB before the app sees them (a raw platform error).
- **Fix:** 4 MB, with the app's own message; the browser maps a 413 to a friendly one. Parity F-15.

### S8 — Low — Import accepts unbounded files (fixed)

- **Where:** `lib/server/backend/controllers/imports.ts` (admins and stock managers only).
- **Risk:** a "zip bomb" `.xlsx` (a few kilobytes unpacking to gigabytes) or a huge CSV could exhaust
  the function's memory.
- **Fix:** at most 2 MB; for `.xlsx`, the unpacked size declared in the zip directory must stay under
  25 MB (checked with `jszip` before `exceljs` unpacks anything); at most 5,000 rows. Friendly
  messages; nothing changes on refusal. Residual: a zip that lies about its sizes is still bounded by
  the 2 MB input and the function's memory limit.

### S9 — Low — Contact form without length limits (fixed)

- **Fix:** name ≤ 100, email ≤ 254, subject ≤ 150, message ≤ 5,000 characters (422), text-only fields,
  line breaks stripped from the email subject.

### S10 — Low — Weak minimum password (fixed)

- 6 characters (Rails' rule) → 8 for customers and admins (`lib/password-policy.ts`, the backend, the
  admin script, Supabase `minimum_password_length`). Launching with a fresh database, no existing
  account is affected. Parity F-14.

### S11 — Low — Type errors could ship (fixed)

- `typescript.ignoreBuildErrors: true` → `false`; the build type-checks, and CI also runs `tsc`.

### S12 — Low — Tokens in `localStorage` (accepted)

- The access and refresh tokens live in `localStorage` (`lib/client/auth-session.ts`), readable by any
  script that runs on the page. Mitigated by the CSP (S4) and by React's escaping; there is no known
  XSS. Moving to httpOnly cookies would change the whole session model (and bring CSRF into scope):
  recorded as a future improvement, not changed now.

### S13 — Configuration — Production settings (done during deployment)

- Supabase Auth: sign-ups disabled (the backend creates accounts with the admin API), site URL and the
  reset redirect on the production domain, refresh-token rotation, 8-character passwords, 2-hour
  recovery links.
- Preview deployments: no production secrets, and `noindex` everywhere (`lib/site.ts` `isIndexable`).
- `.vercelignore` keeps env files, local backups and test material out of a local `vercel deploy`.

## Other changes made for production

- Soft delete (F-16): deleting a product or category archives it; only the super admin lists and
  restores archived records (`controllers/archive.ts`, 403 for everyone else, enforced in the API).
  `create_order` refuses archived products.
- A `super_admin` role (a check constraint on `admin_users.role`).
- Real 404s for missing products (an empty `app/products/loading.tsx` made them "soft 404s" with 200).
- Storefront pages render per request (`force-dynamic`), so stock and prices are never stale.

## Git and secrets

- **History:** `gitleaks git --log-opts=--all` over all 67 commits: no leaks. Manual checks for
  Supabase keys, Resend keys, Cloudinary secrets, JWTs, Postgres URLs with passwords, private keys and
  `master.key`: none committed (a `postgres://…@localhost` placeholder and Rails code _referring_ to
  `secret_key_base` only).
- **Tracked files:** no `.env*` other than `.env.example` (placeholders only), no keys or certificates.
  The parity recordings named `*Credentials.json` hold only error messages.
- **`.gitignore`** covers `.env*` (except `.env.example`), `.vercel`, `/tmp/`, `*.tsbuildinfo`,
  `/test-results/`, `.agents`, `.cursor/skills`. `.vercelignore` repeats the sensitive patterns for
  local deploys; CI deploys only the prebuilt output.
- **Working tree (ignored, never committed):** `.env.local` (local development keys),
  `tmp/visual/.auth/` (local test sessions), `tmp/parity/logs/`.

## Re-audit, 2026-10-10

A delta audit of what changed since 2026-09-29: distance delivery and openrouteservice, guest checkout,
featured products, the Steel & Slate redesign, and the new minimum order amount. Every check above was
run again on the local and test stacks (nothing was tried against production).

| Severity        | Found        | Fixed | Remaining          |
| --------------- | ------------ | ----- | ------------------ |
| Critical / High | 0            | –     | 0                  |
| Medium          | 1 (S14)      | 1     | 0 (residual noted) |
| Low             | 2 (S15, S16) | 2     | 0                  |
| Info            | 1 (S17)      | 1     | 0                  |

### S14 — Medium — Logout didn't end the session (fixed)

- **Where:** `app/api/auth/logout/route.ts` answered `{success: true}` and cleared an unused cookie;
  the header and the admin menu only cleared `localStorage`.
- **Risk:** the Supabase refresh token stayed valid after logout. A token copied before logout (a
  shared computer, a browser extension, an XSS) could keep minting access tokens for weeks.
- **Fix:** `logOut(kind)` in `lib/client/auth-session.ts` posts the access token to
  `/api/auth/logout`, which calls `auth.admin.signOut(token, 'local')` (`endSession` in
  `lib/server/backend/accounts.ts`): that session's refresh tokens are revoked, other devices stay
  logged in. The answer is unchanged with or without a token (parity's `cookieLogout`).
- **Residual:** an access token already issued works until it expires (`jwt_expiry` 3600 s, at most an
  hour); Supabase access tokens are stateless JWTs.
- **Test:** e2e (`security-seo.spec.ts`): after logout, `POST /api/auth/refresh` with the old refresh
  token is 401, for a customer and an admin; Jest for `logOut`.

### S15 — Low — Open redirect after registration (fixed)

- **Where:** `app/register/client.tsx` followed `?redirect=` as given; login already used
  `safeRedirectPath`.
- **Exploit:** `/register?redirect=https://evil.example` (or `//evil.example`) sent a new customer to
  another site right after they created their account, a convincing phishing step.
- **Fix:** `safeRedirectPath` (same-site paths only). **Test:** e2e lands on `/products`.

### S16 — Low (functional) — Saving one setting re-checked distance delivery (fixed)

- `PUT /settings` ran the distance-readiness check (shop pin, rates, `ORS_API_KEY`) even when no
  delivery field was sent, so in distance mode without the key nothing else could be saved. The check
  now runs only when a delivery field is sent (`parseDeliverySettingsUpdate`). Jest.

### S17 — Info — Stale comment (fixed)

- `RATE_RULES.quoteLocationIp` said road distances came from Google (a paid API); it is
  openrouteservice (a daily quota). The limit itself is unchanged.

### The minimum order amount (new; checked)

- The amount lives in `store_settings` (a check constraint refuses negatives; pgTAP
  `minimum_order.test.sql`). Only `admin` and `super_admin` can change it (`settings.update`): a stock
  manager gets 403, anonymous 401 (e2e).
- The server decides: order create compares the minimum with its own catalog quote (discounted prices,
  packs, before delivery). A direct `POST /api/orders` below it, as a customer or a guest, is a 422
  whatever totals the request claims (e2e). Staff's `adminCreated` orders are exempt by design, and
  `adminCreated` from a non-admin is still refused.

### Re-verified, no change needed

- **RLS and grants:** pgTAP (`security_baseline`, `production_hardening` and the newer suites), 11 files.
- **Admin endpoints:** 401 anonymous, 401/403 for customers and stock managers (e2e).
- **IDOR:** customers see only their own orders; a guest order reads only with its token (e2e).
- **Generic 500s**, upload checks (magic bytes, 4 MB) and the import caps: unchanged.
- **Headers** on a production build (`curl -I`): CSP, HSTS, `X-Frame-Options: DENY`,
  `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, no `X-Powered-By`. The CSP frames
  Google Maps (contact page) and loads OpenStreetMap tiles as images.
- **Secrets:** `gitleaks git --log-opts=--all`: 88 commits, no leaks. Tracked env files: only
  `.env.example`. The built client bundle (`.next/static`) holds neither the names nor the values of
  `SUPABASE_SECRET_KEY`, `CLOUDINARY_API_SECRET`, `RESEND_API_KEY` or `ORS_API_KEY`.
- **Dependencies:** `npm audit --omit=dev`: 0 Critical, 0 High, 2 Moderate (exceljs → uuid, accepted
  in S2).

### Accepted (documented, not changed)

- **`/api/products/search` sends `Access-Control-Allow-Origin: *`:** public, read-only catalog data,
  no credentials; parity records the header.
- **No cap on `perPage` / search `limit`:** the catalog is public and bounded by its size; parity
  records `perPage=10000`.
- **A huge quantity of a product without stock tracking** can overflow `numeric(10,2)`: the answer is
  the generic 500, which leaks nothing, and no order is created.
- **Dev-only `braces` (High, stack exhaustion on deeply nested patterns)** through jest 27 and
  lint-staged: never shipped, only run on the project's own files, and npm lists no fixed version.
  `npm audit` without `--omit=dev` counts it 32 times (every package that pulls it in). Revisit with a
  jest upgrade.
- **Tokens in `localStorage`** (S12) stay accepted; S14 now limits what a stolen refresh token is worth
  after logout.

## Re-audit, 2026-11-15

A delta audit of what changed since 2026-10-10: brands, percentage discounts, Pack/Bulk, store hours,
Approved orders and manual-order extra discounts, city zones with normal and urgent delivery, the
Google Places search, saved addresses, and WhatsApp order confirmation. Checked on the local and test
stacks only (nothing was tried against production).

| Severity        | Found   | Fixed | Remaining |
| --------------- | ------- | ----- | --------- |
| Critical / High | 0       | –     | 0         |
| Medium          | 0       | –     | 0         |
| Low             | 0       | –     | 0         |
| Info            | 1 (S18) | 1     | 0         |

### What was checked

- **Authorization of every new endpoint.** Brand writes (`brand.*`), store hours and the delivery
  settings (`settings.update`) are admin-only in `RULES` (stock managers 403, visitors 401; e2e
  `brands.spec.ts`). An extra discount on an order line is refused (422) unless an admin sends a
  manual order (`manual-order-extras.spec.ts`). Saved addresses (`/addresses`) are customers' own:
  another customer's id is a 404, an admin token or none is a 401, at most five each
  (`delivery-zones.spec.ts`).
- **Database.** `brands` and `user_addresses` have RLS on and no grants to `anon` / `authenticated`
  (`security_baseline.test.sql` checks every table; the new pgTAP files check them by name). New
  order columns have check constraints (option, zone, place length, WhatsApp status).
- **Input.** The place search caps the text and validates session tokens and place ids before calling
  Google; the place kept with an order is cut to 300 characters and only ever rendered as text, like
  brand names and descriptions (JSON-LD escapes `<`). Delivery options other than normal / urgent are
  refused; urgent delivery outside the city or without a time is refused server-side.
- **Google Places.** `GOOGLE_MAPS_API_KEY` is server-only (the browser calls `/api/places/*`); searches
  are limited to Pakistan and rate-limited per network (`places-ip`). Residual: quota use is bounded
  by that limit; also set a daily quota and a budget alert on the Google Cloud project.
- **WhatsApp webhook.** POSTs need Meta's `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the
  app secret, compared in constant time; 401 otherwise), the body is capped at 256 KB, each button
  payload carries its own HMAC (key derived from the app secret) so order ids can't be forged, and a
  tap only counts from the order's own phone number; repeats change nothing. Without the WhatsApp
  settings the webhook is a 404 and nothing is sent. Outbound calls send the token in a header, never
  in a URL; staff's phone orders never trigger a message (`whatsapp.spec.ts`).
- **Dependencies and secrets.** `npm audit --omit=dev`: 0 vulnerabilities (dev tooling: 10 low and 8
  moderate, not shipped). `gitleaks git`: no leaks in 26 commits; `gitleaks dir` on the source
  folders: none. The CSP needs no change: Google and Meta are called from the server; the maps are
  OpenStreetMap as before.

### S18 — Info — Webhook verify token compared with `!==` (fixed)

- **Where:** `GET /api/whatsapp/webhook` (Meta's set-up check).
- **Risk:** negligible (the verify token only lets someone read back their own challenge), but a plain
  comparison can leak timing.
- **Fix:** `sameText()` (constant-time) in `lib/server/whatsapp.ts`, as for the signatures.

## Changes since, 2026-11-27: courier rates, pickup, no maps

Not a new audit: the security-relevant facts of the courier-rates change, for the next one.

- **Less attack surface.** The Google Places endpoints (`/api/places/*`), the road-distance calls, the
  maps script and the browser's location access are gone: the CSP no longer allows Google's map hosts,
  and the Permissions-Policy turns geolocation off (`geolocation=()`). No Google key is read any more.
- **New endpoints.** `GET/PUT /api/admin/delivery-charges` and `POST …/preview` need `delivery.update`
  (stock managers and staff without the Delivery section 403, visitors 401); `save_delivery_charges`
  checks the admin's right again in SQL (`admin_can_manage_delivery`, 42501). `PUT
/api/admin/orders/:id/delivery` and the charge override need `order.update`; a manual order's own
  charge too (403 otherwise). `PATCH /api/addresses/:id` changes only the customer's own address (404
  otherwise). `GET /api/cities` is public, static data.
- **Prices.** The rate card is validated twice (field messages in `lib/courier-rate-card.ts`, the
  `courier_rate_card_valid` check on the column). The delivery charge is the server's: a browser's
  `deliveryCharges` that differs is refused (422), and customers never receive the rate card, the
  service or the catalog weights (the quote strips them).
- **Database.** New columns have check constraints (delivery type and service, weights 1–100,000 g,
  charge source); the new functions run as the caller, with an empty `search_path`, and only
  `service_role` may execute them (`courier_rate_card.test.sql`).

## How to re-check

```bash
npm audit --omit=dev --audit-level=high       # dependencies
gitleaks git . --log-opts="--all" --redact     # history
supabase test db                              # RLS, grants, function privileges
E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test e2e/security-seo.spec.ts e2e/soft-delete.spec.ts e2e/minimum-order.spec.ts \
  e2e/brands.spec.ts e2e/manual-order-extras.spec.ts e2e/delivery-charges.spec.ts e2e/whatsapp.spec.ts
```
