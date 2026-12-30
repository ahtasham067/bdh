# PayFast: sandbox, going live, and how it works

Online payment through PayFast's hosted page, beside cash on delivery. Cash on delivery stays the
default and is always offered. Online payment is **off** unless every setting below is in place: a
missing or empty value hides it at checkout (cash on delivery only). Nothing crashes.

The design, the statuses and the security rules are in `docs/PAYMENTS.md`. The analysis of PayFast's
public documentation is in `docs/PAYFAST_REQUIREMENTS.md`. This page is the set-up and the tests.

## How it works

PayFast's public developer reference (premierpayfast.com/developers, API v2.3) documents the direct
API: the status token, the transaction status and the codes. The hosted checkout's own field names
(GetAccessToken, PostTransaction) and the notice's `validation_hash` come from PayFast's integration
guide as built, and are checked by the sandbox payment below.

1. **Access token (server only).** When the customer pays, the server makes a new attempt (basket
   `BDH-<order>-<10 characters>`, amount = the order's total in whole rupees) and calls
   `GetAccessToken` on the environment's host with the Merchant ID and the Secured Key. The Secured Key
   never reaches the browser.
2. **Redirect.** The browser posts a form to PayFast's `PostTransaction` with the one-time token, the
   basket, the amount and three addresses: `SUCCESS_URL` (`/payment/success`), `FAILURE_URL`
   (`/payment/failed`) and `CHECKOUT_URL`, PayFast's notice (`/api/payments/payfast/notify`).
3. **Return URL.** PayFast sends the customer back to the success or failure page. The page passes
   PayFast's fields to the server, removes them from the address, and shows the server's answer. The
   return address alone never pays anything. The mobile app's customers come back to
   `/payment/app/success` or `/payment/app/failed` instead, pages that check the fields themselves and
   open the app again (`docs/PAYMENTS.md`, "The mobile app").
4. **The notice (IPN).** PayFast's server calls `/api/payments/payfast/notify` (GET or POST). An order
   is paid only when all of these hold:
   - `validation_hash` = SHA-256 of `basket_id|secured_key|merchant_id|err_code`, compared in constant time;
   - the basket is one of the shop's attempts;
   - PayFast's status API agrees: a token from `/api/token` (`merchant_id`, `secured_key`,
     `grant_type=client_credentials`, `customer_ip`), then `/api/transaction/<transaction id>`, or
     `/api/transaction/basket_id/<basket>` when the notice carries no transaction id. The record must
     show the same basket, a success code, the full amount and PKR;
   - `mark_payment_paid` records it under a lock. A replay changes nothing (idempotent); a second
     payment on a paid order is flagged `paid_duplicate`, a payment after the deadline `paid_late`.
5. **Codes.**

   | Code         | Meaning (PayFast's reference) | What happens                                                                                   |
   | ------------ | ----------------------------- | ---------------------------------------------------------------------------------------------- |
   | `00`, `000`  | Processed                     | Paid, once the status API agrees. The order is Approved.                                       |
   | `001`, `002` | Pending, time out at the bank | The attempt stays open. The result page says "Payment still processing" and asks for no retry. |
   | `79`         | Alternate success response    | Open as above, logged `code_79_needs_review`. Check it in PayFast's portal.                    |
   | Any other    | Refused or cancelled          | The attempt failed. The customer may try again or cancel, until the deadline.                  |

6. **Failed, cancelled, expired.** Unchanged ("Payment expired"):
   - the customer can cancel (the stock and the cart come back);
   - at the deadline (30 minutes by default) the order is released. First, every attempt nothing was
     heard about is looked up at PayFast by its basket. If PayFast confirms the full amount, the
     order is paid instead (a lost notice and a closed tab). Otherwise it is released as before.

## The settings

Vercel → the project → **Settings → Environment Variables**. Names only here: type the values in
Vercel or in `.env.local`, never in Git or a chat. Paste values without quotes.

| Variable                                      | Secret? | Production (live)       | Preview and Development (sandbox) |
| --------------------------------------------- | ------- | ----------------------- | --------------------------------- |
| `PAYFAST_ENABLED`                             | No      | `true` once live        | `true`                            |
| `PAYFAST_ENV`                                 | No      | `live`                  | `sandbox`                         |
| `PAYFAST_MERCHANT_ID`                         | No      | the live Merchant ID    | the sandbox Merchant ID           |
| `PAYFAST_SECURED_KEY`                         | **Yes** | the live Secured Key    | the sandbox Secured Key           |
| `CRON_SECRET`                                 | **Yes** | already set (cron jobs) | not needed                        |
| `PAYFAST_MERCHANT_NAME`                       | No      | optional                | optional                          |
| `PAYFAST_METHODS`                             | No      | optional (default all)  | optional                          |
| `PAYMENT_TIMEOUT_MINUTES`                     | No      | optional (default 30)   | optional                          |
| `PAYFAST_API_BASE`, `PAYFAST_STATUS_API_BASE` | No      | leave unset             | leave unset                       |

- `PAYFAST_ENV` picks PayFast's hosts: `sandbox` → `ipguat.apps.net.pk`, `live` → `ipg1.apps.net.pk`
  (the status API on port 8443 of the same host).
- **Sandbox and live never mix.** Live keys work only in Vercel's Production environment, sandbox keys
  never there. A host setting that points at the other environment's host turns online payment off.
- `PAYFAST_MODE` was this setting's old name. It is no longer read: rename it to `PAYFAST_ENV`. The
  server logs once, by name, if it is still set.
- Vercel reads changed variables only in a **new deployment**: redeploy after any change.

## The sandbox on Vercel Preview

1. In Vercel → Settings → Environment Variables, add the four sandbox values (`PAYFAST_ENABLED=true`,
   `PAYFAST_ENV=sandbox`, the sandbox `PAYFAST_MERCHANT_ID` and `PAYFAST_SECURED_KEY`). For each, tick
   **Preview** and **Development** only, never Production.
2. Redeploy a Preview: Deployments → the latest Preview → ⋯ → **Redeploy**, or push a commit.
3. Open that Preview's address. On a Preview, PayFast sends the customer and its notice back to that
   same deployment, never to the production domain.
4. Vercel's Deployment Protection, if it is on for previews, answers PayFast's server notice with a 401. That is fine for the test: the return page confirms the payment with PayFast's status API
   instead. On Production the notice works as normal.

Locally, the same four values go in `.env.local` (`npm run dev`). PayFast's notice can't reach your
computer; the return page confirms the payment.

## The sandbox test payment

1. On the Preview, add any product to the cart and go to checkout. The payment choices show "(Test
   mode: no real money is taken.)".
2. Fill in the details, choose **Bank card or bank account**, and press **Place order and pay**.
3. On PayFast's sandbox page, pay by bank account:
   - bank: **Demo Bank**;
   - the account details: the test ones in PayFast's sandbox email (not copied here);
   - OTP: **123456**.
4. Back on the site: **Payment received**, and the order is approved.
5. Admin → Orders → that order. Under **PayFast attempts**:
   - the first part (`BDH-<order number>-…`) is the basket ID: PayFast's order ID for this payment;
   - after "PayFast" comes PayFast's transaction ID.
6. Enter the order ID in PayFast's sign-up form under **Test Order ID**: the basket ID from step 5. If
   the form asks for PayFast's transaction ID, use the one after "PayFast".
7. Optionally: one more payment with **Cancel** on PayFast's page (the order stays open: try again or
   cancel it), and check both in PayFast's sandbox portal.

If online payment doesn't show at checkout, check the settings above for that environment, then
redeploy. If PayFast refuses the start ("PayFast could not be reached"), PayFast's own code and message
are in Supabase → Table Editor → `payment_events` → `detail` (never a key), and in the Vercel logs
(`"event":"payment"`).

## Going live

1. PayFast approves the shop and sends the **live** Merchant ID and Secured Key.
2. Vercel → Settings → Environment Variables, **Production** only:
   - `PAYFAST_ENV=live`;
   - `PAYFAST_MERCHANT_ID` and `PAYFAST_SECURED_KEY`: the live ones;
   - `PAYFAST_ENABLED=true`.
3. Redeploy Production (Deployments → the production deployment → ⋯ → **Redeploy**).
4. Make one small real payment on the live site (the cheapest product).
5. Check it: the order is approved, the admin's order page shows the attempt, and PayFast's portal
   shows the same amount.
6. Refund it in PayFast's portal (or cancel it there, if the portal offers that before settlement),
   then record the refund on the admin's order page: **Record a refund** under the paid attempt.

## Turning it off

Set `PAYFAST_ENABLED=false` (or remove it) in that environment and redeploy. Checkout offers cash on
delivery only; orders still waiting for a payment are released at their deadline.

## Tests

Automated tests never call PayFast: Jest stubs `fetch` (`lib/server/__tests__/payfast.test.ts`), and
Playwright and parity run against the mock (`scripts/parity/lib/mock-payfast.ts`: Pay, Pending,
Decline and Cancel buttons, the status API by transaction and by basket, `POST /mock/settle`).
`e2e/payments.spec.ts` covers each method, declines, cancels, the deadline, a pending payment, a lost
notice with a closed tab, forged, tampered and replayed notices, and the mobile app's payment.
