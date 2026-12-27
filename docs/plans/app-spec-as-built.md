# docs/APP as built (W5)

## Why

`docs/APP` is the mobile app's specification. It was written before the app was built (November 2026). The
app is now built (`bdh-app` M1 to M6, the parity work A1 to A9b) and so are the server milestones (M0a to M0f
and W1 to W4 here). A read-only review of `docs/APP` against both repositories' `main` found statements a
developer or the owner would now act on wrongly. Examples:

- **Sentry:** customers identified by their id; traces for 10% of sessions.
- **CI:** jobs that don't exist.
- **Maestro:** flow files that were never written.
- **The app's checkout:** PayFast turning on in the app with the server's flag.
- **The API address:** always the website's.
- **Development:** USB and `adb reverse`.
- **Server work:** described as missing although it is built.

The app's `docs/spec/` is a snapshot of this folder; the app takes a new one after this merges (A10).

## Changes

Documentation only. `docs/APP/openapi.yaml` is not touched (the app pins it; W4 is its last change).

1. **A status note at the top of every file** (except `openapi.yaml`), dated 28 December 2026:
   - the app and the server milestones are built and merged;
   - "NEW" marks what was new when the spec was written, and every such server change is built (M0a to
     M0f);
   - nothing has run on a phone yet, so the device matrix, the Maestro flows and the release gate are
     still to do;
   - the app's README and `docs/AUTOPILOT_STATE.md` say what was built.

   `READINESS_AUDIT.md` gets "Historical (21 November 2026)" instead: it stays a dated audit.

2. **Statements that are wrong, fixed where they are:**
   - **NON_FUNCTIONAL "Crash and error reporting":**
     - no Sentry user: Sentry's own installation id at most;
     - errors, transactions and breadcrumbs are scrubbed (`beforeSend`, `beforeSendTransaction`,
       `beforeBreadcrumb`), and taps are never recorded;
     - timing data is decided once per launch (about 1 use in 10), with no trace headers;
     - a session note per use;
     - native crashes rely on the Sentry project's settings;
     - a screen that fails to load because of the server is sent as a warning.
   - **NON_FUNCTIONAL, other behaviour:**
     - "data saver" is the expensive-connection signal (Data Saver and Low Data Mode can't be read);
     - the picture cache cap is an `expo-image` patch on Android and `Image.configureCache` on iOS;
     - the Idempotency-Key is kept in memory for the attempt;
     - the "We can't reach the shop right now" notice.
   - **FEATURES:**
     - Sentry is for crashes, errors, a session note per use and sampled timing data;
     - PayFast: the app offers cash only; turning PayFast on needs an app change and a release. The same
       in SCREENS_AND_FLOWS (Checkout).
   - **STACK_AND_PLAN:**
     - **CI:** no CI job diffs the vendored helpers (`npm run shared:check` by hand). The app's CI checks
       the generated types against the pinned contract, not the deployed server.
     - **The project tree:** a pointer to the app's README "Project structure" (the routes are
       `app/(tabs)/(home|categories|search|cart|account)/`, `app/checkout.tsx`).
     - **The environment table:** `EXPO_PUBLIC_API_BASE_URL` may be `https://api.<domain>`;
       `EXPO_PUBLIC_SITE_URL`; development over Wi-Fi (`npm run lan:env`, `npm run api:lan`), no USB and no
       `adb reverse`.
     - **"Start the build":** Wi-Fi only.
     - **The milestone status line:** merged, not device-verified; the parity work A1 to A9b.
   - **TEST_PLAN:**
     - contract response checks run by hand (`npm run e2e:api`), not in CI;
     - the flows that exist in `bdh-app/maestro/` (written, never run), the rest being Jest's;
     - a real Android phone over Wi-Fi;
     - the matrix and release gate not run yet;
     - EAS Update's host;
     - in-app browser pages load the website's Meta Pixel.
   - **API_CONTRACT:**
     - the API address (`api.<domain>`, `EXPO_PUBLIC_SITE_URL`);
     - built server rules described as missing: the page-size cap, "Delivered" as final, and the address
       stored with an order.
   - **BUSINESS_RULES:** the same built server rules.
   - **DATA_AND_SECURITY:** the "NEW" and "proposed" items, and the risks that are closed (2, 6, 15, 16),
     marked done.
   - **YOU_MUST_DO (docs/APP):**
     - the items that are done (the delivery rules, the WhatsApp confirm-only button, `/account/delete`, the
       SDKs);
     - the env vars set now;
     - a pointer to bdh-app `docs/YOU_MUST_DO.md` for the current ordered list: the `api.` domain and its
       health check, `EXPO_PUBLIC_SITE_URL` and `EXPO_PUBLIC_APP_ENV`, the Meta Pixel decision for pages
       the app opens, and the deploy email's Resend 403.
3. Each "(U)" item of the review is checked in the code before it is changed. If it doesn't hold, it is left
   as written.

## Checks

- **Formatting:** `npx prettier --check` on the changed files, and the CI format check
  (`scripts/ci/format-check.sh`).
- **Tests:**
  - `./run-tests.sh`;
  - lint and the build: no code changes, but the pre-commit hook runs them.
- **Links:** every link anchor in the changed files resolves (a small script over the headings).
- **The PR:** the `run-e2e` label (the rule for website PRs); then the deploy is watched to the end.

## Plan review

An independent review checked the corrections in the code (all hold) and found 3 must-fix and 7 should-fix
items, plus nits. All are folded in; where this section and "Changes" differ, this section wins.

- **Must-fix:**
  - **The status note can't say every "NEW" item works.** Built is not working:
    - push sends nothing until `EXPO_ACCESS_TOKEN` is set;
    - app links need the domain, `APPLE_TEAM_ID` and the Play SHA-256 (`public/.well-known/assetlinks.json`
      is `[]`);
    - FEATURES' "NEW GET /api/app/config" for the shop's contact was never built (it returns versions and
      flags only).

    The note names these exceptions. The lines that contradict it are fixed inline too:
    - FEATURES' "not enforced today";
    - DATA_AND_SECURITY's "Nothing here is fixed by this pack" and "Suggested direction (not done)";
    - the risks that are closed (2, 6, 9, 11, 15, 16).

  - **CI is GitHub Actions** (lint, format, typecheck, Jest, `api:check`), not EAS Workflows. The EAS
    Maestro smoke workflow exists but needs a paid Expo plan and has never run. STACK_AND_PLAN and TEST_PLAN
    say so.
  - **The environment table's "Where" column:**
    - `eas.json` sets only `EXPO_PUBLIC_APP_ENV` (and the e2e profile's API address);
    - preview and production take `EXPO_PUBLIC_API_BASE_URL` (and `EXPO_PUBLIC_SITE_URL`,
      `APP_LINKS_HOST`) from the EAS environment variables, which `eas update` also reads;
    - `APP_LINKS_HOST` gets a row.
- **Should-fix:**
  - **PayFast:** FEATURES' flag row and the SCREENS_AND_FLOWS sitemap line too.
  - **DATA_AND_SECURITY's "API base URL (the site's address)":** allows `api.`.
  - **Source maps:** for an EAS Update, they are uploaded by hand (`sentry-expo-upload-sourcemaps`).
  - **The unreachable notice:** in SCREENS_AND_FLOWS "App-wide states" too.
  - **Rule: every heading and section number stays.** The app links to `docs/spec` anchors and quotes
    section names.
  - **The env vars aren't claimed as set:** the owner's list is pointed to instead.
  - **The app's AUTOPILOT_STATE is stale** (A9b): the app's A10 updates it. The note points to the app's
    README and AUTOPILOT_STATE as the record.
- **Nits:**
  - Maestro: the flows not written are "to write", not "covered by Jest";
  - the contract checks use Ajv;
  - `PARITY_NEXT_HOST` exists;
  - "no cable, no `adb reverse`" (Maestro on a phone uses `adb` over Wireless debugging);
  - the old status paragraphs (STACK_AND_PLAN, API_CONTRACT) merge into the new note;
  - the project tree pointer names `app/products/[slug].tsx`;
  - NON_FUNCTIONAL's scrubbed fields add cookie and set-cookie.
- **Checks added:**
  - no heading changed: `git diff main -- docs/APP | grep '^[-+]#'` prints nothing;
  - `openapi.yaml` and `design/` unchanged: `git diff --quiet main -- docs/APP/openapi.yaml docs/APP/design`;
  - the stale words grepped again after editing;
  - the pre-commit hook runs `run-tests.sh` and ESLint, not the build: the build runs by hand.
- **For A10 (the app):**
  - take the snapshot from `bdh` main's merge commit, and update SOURCE.md's source row and its
    "Refreshing" command;
  - the Wi-Fi local decision can go once "Start the build" and the environment table say Wi-Fi;
  - the re-snapshot breaks no test: only `tokens.test.ts` reads `docs/spec`, and its file is unchanged.

## As built

- **A status note at the top of nine files** ("As built, 28 December 2026"): what is built, the three items
  that need the owner before they work, nothing run on a phone yet, and where the record is.
  `READINESS_AUDIT.md` is marked historical. The old status lines in STACK_AND_PLAN and API_CONTRACT point to
  the note.
- **Inline fixes:**
  - **NON_FUNCTIONAL:** the unreachable notice, the picture cache cap as built, the Idempotency-Key in
    memory, the expensive-connection signal, Sentry (no user, three hooks, taps never sent, once per
    launch, no trace headers, source maps for an EAS Update, load failures as warnings).
  - **FEATURES:** "Delivered is final" and the phone rule built (M0b), Sentry's scope and no Meta for app
    orders, PayFast needing an app change, the shop's contact from the vendored `lib/store-contact.ts`.
  - **SCREENS_AND_FLOWS:** PayFast (the sitemap and Checkout) and the unreachable notice in "App-wide
    states".
  - **STACK_AND_PLAN:**
    - CI (GitHub Actions; `api:check` against the pinned contract; `shared:check` by hand);
    - the tests and build rows;
    - the project tree's pointer;
    - the environment table: `.env.local` and the EAS environments, `api.`, `EXPO_PUBLIC_SITE_URL`,
      `APP_LINKS_HOST`, Wi-Fi;
    - "Start the build" over Wi-Fi.
  - **TEST_PLAN:**
    - Maestro written, never run;
    - the contract checks by hand with Ajv;
    - a phone over Wi-Fi;
    - the flows that exist;
    - the EAS Update host and the Pixel in pages opened from the app;
    - the matrix and release gate not run.
  - **API_CONTRACT:** the `api.` address, the page-size cap, "Delivered is final" and the stored address,
    as built.
  - **BUSINESS_RULES:** the same rules, as built.
  - **DATA_AND_SECURITY:**
    - the intro;
    - the `api.` address in the bundle table;
    - risks 2, 6, 9, 11, 15 and 16 marked done.
  - **YOU_MUST_DO:**
    - the WhatsApp template built (M0e);
    - the SDKs in the code;
    - `/account/delete` built;
    - the milestone variables to set now;
    - "Delivered is final" enforced;
    - a pointer to bdh-app's ordered list and what it adds.
- **Checks run:**
  - no heading changed (the only `#` lines in the diff are shell comments in code blocks);
  - `openapi.yaml` and `design/` unchanged;
  - every `docs/APP` link anchor resolves (a script over the headings);
  - the stale words grepped again: the remaining "today" lines are still true (follow-ups not done, the
    shop's hours, sign-up).

## After the code review

An independent review of the diff found 2 must-fix, 6 should-fix and some nits. All are fixed.

- **Must-fix:**
  - **The shop's contact is in `GET /api/app/config`** (`lib/server/app-config.ts`, `contact: { phone,
whatsapp }`, since November). The plan review's "never built" was wrong. The app doesn't use it: it shows
    the contact from its vendored `lib/store-contact.ts`. The note and FEATURES say so, and it is no longer
    listed as the owner's.
  - **More settings gate built work:** the server ignores `Idempotency-Key` until `IDEMPOTENCY_SECRET` is
    set, and the update prompts need the `APP_IOS_*` and `APP_ANDROID_*` variables. The note lists them with
    push and app links, and DATA_AND_SECURITY's risk 2 says so.
- **Should-fix:**
  - **DATA_AND_SECURITY's risk table:** the old directions no longer follow "Done", and the column reads
    "Suggested direction (done where marked)".
  - **YOU_MUST_DO:**
    - the phone rule's "needs NEW work" is built (M0b);
    - the WhatsApp template `order_confirmation_v2` is approved by Meta, as API_CONTRACT says.
  - **TEST_PLAN's flows:** some have names that differ from the table.
  - **STACK_AND_PLAN:** a missing full stop.
- **Nits:**
  - "Delivered is final" is built in the API, the database and the admin pages (API_CONTRACT,
    BUSINESS_RULES, FEATURES);
  - `npm run api:lan` runs in its own terminal;
  - the `e2e` profile's address in `eas.json`;
  - the note says the app's AUTOPILOT_STATE is brought up to date by A10;
  - the load-failure warning's tags;
  - CI "would need a read-only token", not "can't".
- **Left as it is:** the website's `TESTING.md` still mentions `adb reverse` for the app. It is outside
  `docs/APP`, and A10's report lists it.
