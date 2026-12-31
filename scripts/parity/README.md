# Parity harness: the app against the Rails golden master

Before the Rails API was removed, every API call the frontend makes was recorded against the Rails
app: 317 scenarios covering every row of the migration plan's functionality inventory (ids like `C1`,
`O2`, `AD9` in each scenario), error paths and a role matrix. Those recordings are the **golden
master** (`golden/`). They can't be re-recorded now, so treat them as read-only.

`npm run parity:check` replays the same scenarios against the current app (Next.js on the local
Supabase stack) and compares every response with the golden master: status, headers that matter,
body with its JSON types intact (the string `"150.0"` and the number `150` differ), emails sent, and
the database state after writes.

## Running it

```bash
supabase start                 # the local stack (API 26421, DB 26422)
npm run parity:check           # build Next, record every suite, compare with the golden master
```

It resets the local database to the seed data for every suite, and the Supabase Auth users with it.

Pieces: `npm run parity:record -- [--label name] [--suites a,b] [--no-build] [--no-servers]` writes
`tmp/parity/recordings/<label>` (default label `candidate`); `npm run parity:compare -- [label]
[--suites a,b]` compares it with the golden master and writes `tmp/parity/reports/golden--<label>.md`.
`npm run parity:test` and `npm run parity:typecheck` check the harness itself.

Ports: Next on 3000, the Resend mock on 4010, the Cloudinary mock on 4011 (override with
`PARITY_NEXT_PORT` / `PARITY_RESEND_PORT` / `PARITY_CLOUDINARY_PORT`). Next listens on `127.0.0.1`;
`PARITY_NEXT_HOST=0.0.0.0` also opens it to the local network, for a phone running the mobile app's
development build (TESTING.md).

## How it works

- **Data**: `supabase/seed.sql` holds the fixture set the golden master was recorded on (pricing
  quirks, sized products, legacy `original_id`s, 16 orders…); `scenarios/fixtures.ts` mirrors its ids.
  Each suite truncates the public tables, loads the seed again and recreates the seeded accounts'
  Supabase Auth logins (`scripts/dev/seed.ts`).
- **Scenarios**: `scenarios/*.ts`, grouped in suites that run in order and share state (captured ids,
  reset tokens, an exported CSV). Requests go to the Next `/api` routes. Calls the app used to make to
  Rails directly (`rails(...)`: the SSR product page, related products) replay against the Next route
  that replaced them (`candidate.path`, else the same path), keeping `Accept: application/json`.
- **Server**: the production build of Next with the Supabase keys of the local stack. Email goes to a
  Resend mock and images to a Cloudinary mock (`CLOUDINARY_URL` with `upload_prefix`); the
  recordings list the uploads and deletions each write caused under `cloudinary` (not compared).
  Nothing leaves the machine, and the real credentials in `.env.local` are overridden.
- **Compare**: values that legitimately differ per run are normalized (run-time timestamps keep their
  format class, image URLs become the Rails blob they stand for via `fixtures/image-map.json`,
  guest-email epochs, download dates); the rest is compared type-exactly. Database views (`lib/db-views.ts`)
  produce the columns the golden master recorded from the Rails schema.

## Reading a comparison

| outcome  | meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| match    | identical after normalization                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| expected | differs, and the scenario declares an approved change (`candidate.expectedDiff`: fixes F-1…F-5, F-7 (the publish toggle saves) and F-8 (orders with a product sold below cost are confirmed), the category image field, the health route; and the changes made after the port: F-9 (the server prices orders and checks stock; items record size, color and pack; revenue is the price charged less the size's cost), F-10 (a discount of 0 is none), F-11 (the .xlsx import/export, admins only), F-12 (sizes in the listing, search discounts from the API), and the production hardening: F-13 (product costs for admins only), F-14 (8-character passwords), F-15 (4 MB images), F-16 (deleting archives); and for the mobile app, F-17 (at most 100 per page without an admin token), F-18 (a delivered order is final) F-19 (a customer's order needs a valid mobile, the email optional, so an address without an email is kept); and F-20 (delivery priced from the courier's rate card by weight and city: the order scenarios send a city and no delivery charge of their own)) |
| diff     | unexpected difference — a parity bug                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| missing  | a recording is absent on one side                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| skipped  | intentionally not replayed (`candidate.skip`, e.g. the broken `/api/v1/products/search` that was never ported, and the routes removed for security: the legacy `/api/admin/products*` and the cookie login `/api/auth/login`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

The expected result is **176 match, 125 expected, 0 diff, 0 missing, 16 skipped**. A new scenario has
no golden recording, so it shows up as `missing`; cover new behaviour with Jest or Playwright instead.

## End-to-end tests (Playwright)

`e2e/*.spec.ts` drive the real pages in Chrome against the stack `serve.ts` starts, which loads the
seed data and exposes a control server (port 4012: `POST /reset`, `GET /emails`) that the tests use
to reset the data at the start of each file and to read the emails the app sent.

```bash
npm run parity:serve           # build Next and start the stack (--no-build reuses the last build); leave it running
npm run test:e2e               # in another terminal
```

The system Chrome is used (`E2E_CHANNEL=` switches to Playwright's own Chromium, which needs
`npx playwright install chromium`). `E2E_BASE_URL` / `E2E_CONTROL_URL` point the tests at another stack.

To use the shop rather than test it, `npm run parity:serve -- --keep-data` leaves the local database as
it is: the settings, products, orders and accounts made there stay (bdh-app's `npm run phone` starts the
stack this way). Only seeded accounts without a login get theirs. `POST /reset` still resets when asked.

## Safety

- Everything under `tmp/` is git-ignored; recordings contain only fixture data, and tokens are redacted.
- The golden master's scenario texts describe Rails' behaviour on purpose: that is what the app keeps.
