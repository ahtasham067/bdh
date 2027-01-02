# Testing

| Layer                   | What it covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Command                                         | Needs                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------- |
| Type checks             | the app, the tests and the scripts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `npm run typecheck`, `npm run parity:typecheck` | —                                 |
| Unit tests (Jest)       | backend helpers (params, casting, validation messages, serializers, images, routing), Rails-behaviour helpers, the browser session helper, delivery slots                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `npm test`                                      | —                                 |
| Database tests (pgTAP)  | security (RLS, grants), pricing views, the order/product/size functions, the schema                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `supabase test db`                              | local Supabase                    |
| API parity              | every API call the frontend makes (317 scenarios), compared with recordings of the old Rails API: responses with exact JSON types, error bodies, the role matrix, database state after writes, emails, CSV bytes                                                                                                                                                                                                                                                                                                                                                                                                                            | `npm run parity:check`                          | local Supabase, Chrome not needed |
| Lint                    | ESLint (Next Core Web Vitals + TypeScript), errors fail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `npm run lint`                                  | —                                 |
| End-to-end (Playwright) | real pages in Chrome: browsing, cart, checkout, accounts, password reset, contact form, admin (every role), the admin's order page, the home page's featured row and brand strip (0 to 100 brands at 360–1440px), search scoped by category and brand (chips, the address, the header's "Search in", phones' Filters button), the light-only look (with axe color-contrast checks), card and list views, product pictures (`product-images.spec.ts`: five at most, one cover, wrong type or size, the Products right, the admin's uploads at 1, 3 and 5, cover only on cards and in the cart, the gallery at 1280 and 390, the placeholder) | `npm run parity:serve`, then `npm run test:e2e` | local Supabase, Chrome            |

`./run-tests.sh` runs the fast layers: both type checks, Jest, the parity harness's own unit tests,
and pgTAP when the local Supabase is running. The pre-commit hook (`.husky/pre-commit`) calls it.

## Unit tests (Jest)

`jest.config.js` picks up `lib/**/__tests__/*.test.ts(x)` and `__tests__/*.test.ts` (route handlers too,
with their server modules mocked: `__tests__/orders-route.test.ts`) in a Node environment (`jest.environment.js` adds Node's `fetch`/`Request`/`FormData`/`File` globals, which
Jest 27 lacks). `server-only` is mapped to an empty module so server code can be imported.

```bash
npm test
npx jest lib/server/backend        # one folder
npx jest --watch
```

`lib/server/rails-compat/__tests__/rails-compat.fixtures.json` holds expected values that Ruby
(ActiveSupport) produced before the Rails app was removed: decimal formatting, `to_i`, casting,
numericality and slug rules. Treat it as reference data.

## Database tests (pgTAP)

`supabase/tests/database/*.test.sql`, run inside a transaction that is rolled back:

```bash
supabase test db
```

Add one for every schema change: new tables must keep RLS on and grant nothing to `anon` /
`authenticated` (`security_baseline.test.sql` checks every table).

## API parity (the Rails golden master)

`scripts/parity/` replays 317 scenarios against the app and compares each response with the one the
Rails API gave before it was removed (`scripts/parity/golden/`). Expected result:

```
match: 182  expected: 119  diff: 0  missing: 0  skipped: 16
```

The expected differences are approved changes (F-1…F-17: fixes, the variants and pricing work, and
the production hardening: product costs for admins only, 8-character passwords, 4 MB images, deleting
archives); the skipped ones are endpoints that were never ported or were removed for security. Any
`diff` is a regression.
Details, options and how the comparison works: `scripts/parity/README.md`.

## End-to-end (Playwright)

```bash
PARITY_NEXT_PORT=3100 npm run parity:serve                  # builds Next and starts it on the seed data with mocked Resend/Cloudinary
E2E_BASE_URL=http://127.0.0.1:3100 npm run test:e2e          # in another terminal
```

Specs are in `e2e/`; each file resets the data through the stack's control server (port 4012) and can
read the emails the app sent. They use the system Chrome (`E2E_CHANNEL=` for Playwright's Chromium).

Both the parity suite and the browser tests reset the local database to `supabase/seed.sql`.

**A phone on the stack** (the mobile app's development builds): by default Next listens on `127.0.0.1`
only. An Android emulator reaches it at `10.0.2.2`. A physical phone, Android or iPhone, uses Wi-Fi (no USB
cable and no `adb reverse` since 21 November 2026): bdh-app's `npm run lan:env` writes the phone's API
address (`http://<LAN IP>:3100`) into its `.env.local`, then the stack is reached in one of two ways:

- start the stack as usual (`PARITY_NEXT_PORT=3100 npm run parity:serve`) and run bdh-app's
  `npm run api:lan` in its own terminal (this computer's LAN port 3100 forwarded to the stack on
  `127.0.0.1:3100`);
- or start the stack with `PARITY_NEXT_HOST=0.0.0.0 PARITY_NEXT_PORT=3100 npm run parity:serve`, so it
  answers on this computer's network address itself (printed at start). Then `api:lan` isn't needed, and
  can't run: both want the port.

Either way the test data and mocked services answer anyone on that network, so use a trusted network only.
Steps, firewall ports and router isolation: bdh-app README "Run on an Android phone over Wi-Fi".

**Safe retries on the stack** (the app's `Idempotency-Key`, M0b): the stack makes its own throwaway
`IDEMPOTENCY_SECRET` at each start (`scripts/parity/lib/stack.ts`), so nothing needs setting. Its control
server's `POST /order-requests/hold` claims a key as if its request were still running (or `ageHours` old),
which `e2e/order-integrity.spec.ts` uses for the 409 and the daily expiry.

**Account closing and app links on the stack** (M0c, M0f): its control server's `GET /accounts/<id>` shows
a customer account as the database and Supabase Auth hold it (placeholder email, phone, ban, saved
addresses), which `e2e/account-closing.spec.ts` reads after closing one; that spec always registers new
accounts, never the seeded ones. The stack sets a made-up `APPLE_TEAM_ID` (`ABCDE12345`), so
`/.well-known/apple-app-site-association` answers (`e2e/app-links.spec.ts`).

`contrastProblems(page)` in `e2e/support.ts` runs axe-core's color-contrast rule on the page as it
is and returns one line per failing element; `light-only.spec.ts` and `product-views.spec.ts` expect
none.

## In CI

`.github/workflows/ci.yml` runs these layers on each pull request (typecheck, ESLint, Jest, harness
tests, build; migrations from scratch and pgTAP; the Playwright `@smoke` tests and the parity check on the
local stack), and `security.yml` runs `npm audit --omit=dev --audit-level=high` and a gitleaks scan of the
history. The `@smoke` tests run again before every deploy.

The rest of the Playwright suite is **label or manual only** (`.github/workflows/e2e.yml`, 3 shards, about
10 minutes): add the label `run-e2e` to every pull request that touches checkout, payments, admin,
migrations, Leopards or orders, or start it by hand (Actions → Full end-to-end → Run workflow). Nothing
else runs it. See `docs/CICD.md`.
