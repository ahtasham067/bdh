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
