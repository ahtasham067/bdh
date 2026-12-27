# W3: no Meta Conversions API for the app's orders; the privacy policy's missing parts

## Context

The mobile app's spec decided on no third-party tracking: no Meta app events, no tracking prompt, and
the App Store label "Data Not Used to Track You" (docs/APP/DATA_AND_SECURITY.md "Privacy",
docs/APP/YOU_MUST_DO.md "Data safety / App privacy").

Two things on the website don't match that yet.

**1. Meta hears about app orders.** When `META_CAPI_TOKEN` is set, `app/api/orders/route.ts` sends
Meta's Conversions API a Purchase for every checkout order, the app's included. The event carries the
order's value and products, the email and phone hashed, the IP address and the user agent
(`lib/server/meta-capi.ts`). For Apple and Google, sending hashed contact details from an app's orders to
an ad network counts as tracking. The app would then need the App Tracking Transparency prompt and
different store answers.

The app sends `X-App-Platform` on every call (the app's API contract; `proxy.ts` logs it). The browser
never does, and the Meta Pixel never runs in the app.

`lib/server/payments/http.ts` `whenPaid` also sends a Purchase, once an online payment is confirmed. The
app has no online payments (its intended difference: cash on delivery only, `flags.onlinePayments`
unused), so an app order never gets there. A payment's confirmation comes from PayFast or the
customer's browser, not from the app, so that request couldn't say where the order came from anyway.

**2. The privacy policy** (`app/privacy-policy/client.tsx`, `PRIVACY_POLICY_UPDATED` in
`lib/privacy-policy.ts`) already covers the push token, the app version, Expo and Firebase. It doesn't
say:

- that crash reports go to Sentry (the server's `lib/server/sentry.ts` when `SENTRY_DSN` is set, and the
  app's own Sentry);
- that the app does no tracking.

The app's release notes (bdh-app `docs/release/PRIVACY_ANSWERS.md`, "The website's privacy policy:
what it still needs") have a draft.

## Changes (after the plan review)

1. **`lib/server/app-request-log.ts`:** `isAppRequest(headers)`, true when the request carries
   `X-App-Platform` (any value, an empty one too). `appRequestEntry` uses it, and so does the orders route.
   The header can only switch the Purchase off, so trusting it is safe.
2. **`app/api/orders/route.ts`:** no `sendPurchaseEvent` when `isAppRequest(request.headers)`.
   - Everything else is unchanged: the WhatsApp confirmation, the push, the order.
   - The comment says why.
3. **`lib/server/payments/http.ts` `whenPaid`:** a comment. App orders never pay online today: the app
   sends `paymentMethod: 'cod'` and never calls `/api/payments/*`. If the app ever pays online, orders
   first need to record where they came from, as PayFast's notify call carries no app header.
   `docs/PAYMENTS.md` records it.
4. **The privacy policy** (`app/privacy-policy/client.tsx`):
   - **"Who we are":** the website (which can also be installed from the browser), and the BDH app for
     Android and iPhone from Google Play and the App Store. The old "the app for Android, which shows the
     same website" was the never-published Trusted Web Activity.
   - **The Meta Pixel item:**
     - it runs on our website's pages;
     - orders placed in our app from Google Play or the App Store are not reported to Meta;
     - the app itself has no ads, advertising ID or analytics.
     - Website pages the app opens in your phone's browser (help pages, order tracking, this policy) are our
       website, and the Pixel runs there as on any visit. That is the honest state today. Whether the
       app should open them without the Pixel is an owner decision, recorded in bdh-app's YOU_MUST_DO.
   - **Crash reports** (new item in "What we collect automatically"):
     - when the app or our server runs into an error, Sentry receives a report of what went wrong (the
       screen or page, the app's version, the kind of phone);
     - email addresses, phone numbers, passwords and tokens are removed, and so are the request's body,
       headers and query;
     - in the app, a logged-in customer's report carries their customer number;
     - the app also sends Sentry timing data for about 1 in 10 uses, to find slow screens;
     - Sentry is set not to store IP addresses (its "Prevent Storing of IP Addresses", which
       docs/APP/YOU_MUST_DO.md and docs/PRODUCTION_DEPLOYMENT_GUIDE.md already require).
     - No code override of the IP: the app's scrubber keeps only `user.id`, guests have no user, and traces
       skip `beforeSend`. The project setting covers all of them.
   - **"The services that run the shop for us"** adds Sentry.
   - **"What you give us"** loses the old "We only take cash on delivery" line, which contradicted the
     online payments item. The new sentence keeps "cash on delivery" for `e2e/pwa.spec.ts`.
   - **`PRIVACY_POLICY_UPDATED`** is the deploy day. `lib/privacy-policy.ts`'s comment covers both apps.
5. **Docs:**
   - **CLAUDE.md:**
     - line 99: the header now also turns off Meta's server Purchase;
     - the Meta line: not for app orders;
     - the Jest roots line, for the new route test.
   - **docs/PRODUCTION_DEPLOYMENT_GUIDE.md:** the `META_CAPI_TOKEN` row and the app request logs.
   - **docs/APP:**
     - API_CONTRACT.md: the headers line, and the Sentry scrubbing claim (no names or addresses in free
       text);
     - DATA_AND_SECURITY.md "Privacy";
     - YOU_MUST_DO.md's "Privacy policy URL" row.
   - **TESTING.md:** the Jest row. `docs/APP/openapi.yaml` is left alone (the app pins it).

**The app's follow-up** (bdh-app, after this merges and deploys):

- **PRIVACY_ANSWERS.md:**
  - the policy's date;
  - the Meta decision section marked done;
  - "what it still needs" replaced by what the live policy says;
  - the Pixel in opened pages as an owner decision.
- **YOU_MUST_DO:** that decision.

## Tests

- **Jest, a route test (`__tests__/orders-route.test.ts`, the root Jest reads).** It imports
  `@/app/api/orders/route` with these mocked: `next/server`'s `after` (its callbacks collected), the
  backend, rate limits, idempotency, WhatsApp, push, and `meta-capi`'s `conversionsApiEnabled` (the
  pixel id is empty in tests).
  - a website checkout order queues one Purchase, the WhatsApp confirmation and the push;
  - the same order with `X-App-Platform: android`, `ios` or an empty value: no Purchase, the rest
    unchanged;
  - staff's phone order (adminCreated): no Purchase, as before;
  - an online payment order: no Purchase at order time, as before.
- **Jest:** `isAppRequest` and `appRequestEntry` (`lib/server/__tests__/app-request-log.test.ts`).
- **Playwright:** `e2e/pwa.spec.ts`'s privacy test also checks Crash reports, Sentry, and that app orders
  are not reported to Meta. The full suite runs through the `run-e2e` label.
- **The rest:**
  - `./run-tests.sh` (both type checks, Jest, the parity harness's units, pgTAP);
  - `npm run lint`, the format check on changed files (`scripts/ci/format-check.sh`), `npm run build`,
    `npm run parity:check`, `supabase db lint`;
  - no migration.

## Not changed

- The Pixel on the website, and the Purchase for website orders.
- The WhatsApp confirmation for app orders. It is the shop's own order message (Meta only delivers it,
  as for website orders) and is described in the policy already.

## Plan review

An independent review found 4 must-fix and 6 should-fix items, plus nits. All are folded in above.

- **Must-fix:**
  - the route test's place: Jest's roots are `lib/` and `__tests__/`;
  - "the app" was ambiguous: the never-published Trusted Web Activity versus the native app;
  - the Pixel runs in the website pages the app opens;
  - an IP override in the app couldn't cover guests or traces. The project setting does.
- **Should-fix:**
  - the scrubbing claim (names and addresses in free text aren't removed);
  - performance traces;
  - the docs list;
  - the app's follow-up;
  - future online payments need an order-origin marker;
  - the format check.
- **Nits:**
  - one `isAppRequest`;
  - the old cash-only line;
  - the date is the deploy day.

## After the code review

An independent review of the diff found 1 must-fix, 7 should-fix and some nits. All are fixed.

- **Must-fix: the customer number.** The app never calls `setReportedCustomer`, so Sentry's own random
  installation id goes with every app report (the React Native SDK copies the native user, and the app's
  scrubber keeps `user.id`). The policy now says a report can carry "a random number that Sentry gives
  that installation of the app, never your name or customer number". The app's follow-up corrects
  bdh-app `docs/release/PRIVACY_ANSWERS.md` (a per-installation id, not "the customer id"), and either
  removes the unused `setReportedCustomer` or keeps the policy in step if it is ever wired.
- **Should-fix:**
  - **Sessions:** the app doesn't turn off Sentry's automatic sessions (on by default), which the release
    plan's crash-free gate needs. The policy now says the app tells Sentry each time it is used whether it
    crashed.
  - **"Not reported to Meta"** now says "for its ads": Meta's WhatsApp still delivers the order message.
  - **The IP setting** is the owner's. docs/APP/YOU_MUST_DO.md §6 says it must be on before the app's
    `EXPO_PUBLIC_SENTRY_DSN` is set, and the deployment guide says the policy relies on it. The website's
    own reports carry no visitor IP (no headers, no user).
  - API_CONTRACT.md's website Sentry section described the app's scrubber; it now says what
    `lib/server/sentry.ts` does. Its headers line no longer repeats itself.
  - The deployment guide's `META_CAPI_TOKEN` row got its missing full stop.
  - `lib/server/meta-capi.ts`'s header comment names the app's orders.
- **Nits:**
  - CLAUDE.md's Meta line names the app's orders in the existing sentence;
  - DATA_AND_SECURITY.md's crash report line is accurate;
  - "to find what is slow" (the app times no screens).
