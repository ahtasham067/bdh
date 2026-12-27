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

## Changes

1. **`lib/server/meta-capi.ts`:** `fromMobileApp(request)`, true when the request carries
   `X-App-Platform` (any value; it is the app's header, and a browser that sends it only opts itself
   out). The doc comment gives the reason.
2. **`app/api/orders/route.ts`:** no `sendPurchaseEvent` when `fromMobileApp(request)`.
   - Everything else is unchanged: the WhatsApp confirmation, the push, the order.
   - The comment says why, and why `whenPaid` needs no check.
3. **`lib/server/payments/http.ts` `whenPaid`:** a comment only (app orders never pay online).
4. **The privacy policy:**
   - **"What we collect automatically" gets a Crash reports item.** When the app or the server runs into
     an error, Sentry receives a report: the screen or page, the app's version and the kind of phone.
     Before it leaves the phone or the server, names, phone numbers, email addresses, addresses,
     passwords, tokens and links with personal details are removed. A logged-in customer's report in the
     app carries only their customer number. The IP address is not sent with the app's reports, which
     needs the app's change below.
   - **The Meta Pixel item** says it runs on the website only. Orders placed in the app are not reported
     to Meta, and the app itself has no ads, advertising ID, analytics or tracking.
   - **"The services that run the shop for us"** adds Sentry (error reports, as above).
   - `PRIVACY_POLICY_UPDATED` becomes 27 December 2026.
5. **Docs:**
   - the CLAUDE.md Meta Pixel / Conversions API line;
   - `docs/APP/DATA_AND_SECURITY.md` "Privacy": the policy now covers crash reports and no tracking, and
     app orders send nothing to Meta;
   - `docs/APP/YOU_MUST_DO.md`'s "Privacy policy URL" row.

**The app's side** comes in a separate bdh-app change, after this one: its Sentry events get
`user.ip_address` overridden. Sentry's React Native docs say the backend infers the IP by default unless
`setUser` gives another value ("Users' IP Addresses"). The policy's "not sent" holds once that change is
merged. No app build exists, and the app's Sentry DSN isn't set yet, so no report goes out before then.

## Tests

- **Jest** (`lib/server/__tests__/meta-capi.test.ts`), `fromMobileApp`:
  - a browser request (no header) gets the Purchase;
  - `X-App-Platform: ios`, `android`, an unknown value and an empty value don't.
- **Jest, a new route test** (`app/api/orders/__tests__/route.test.ts`):
  - `POST` with the backend, rate limits, idempotency and `after` mocked;
  - a website checkout order queues `sendPurchaseEvent` once;
  - the same order with `X-App-Platform: android` doesn't, but still queues the WhatsApp confirmation and
    the push;
  - staff's phone order (adminCreated) still gets no Purchase.

  If mocking the route's modules proves too heavy, the decision moves into one exported function
  (`purchaseOnOrder(request, body, data)`) tested on its own, and the route calls it.

- **Playwright:** `e2e/` checks the policy's new words on `/privacy-policy` (Crash reports, Sentry, the
  app's orders and Meta). The full suite runs through the `run-e2e` label.
- **The rest:**
  - `./run-tests.sh` (both type checks, Jest, the parity harness's units, pgTAP);
  - `npm run lint`, `npm run build`, `npm run parity:check`.
  - No migration, so the migration safety checks don't apply. `supabase db lint` runs anyway.

## Not changed

- The Pixel on the website, and the Purchase for website orders.
- The WhatsApp confirmation for app orders. It is the shop's own order message (Meta only delivers it,
  as for website orders) and is described in the policy already.
