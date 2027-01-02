# Online payments (PayFast)

Checkout offers four ways to pay:

- **Cash on delivery** (the default, unchanged).
- **Bank card or bank account**, **Easypaisa** and **JazzCash**, all through PayFast's hosted payment page.

BDH never sees, collects, logs or stores a card number, a CVV or a wallet PIN: the customer types them on PayFast's page. Staff's phone orders (`/admin/orders/new`) are not affected.

> **Status of the PayFast details below.** PayFast's site (gopayfast.com) blocks automated readers, so
> its official documentation could not be read while this was built. The integration follows the flow
> used by established open-source PayFast Pakistan modules (Blesta's gateway, 2026). Every endpoint,
> field and code must be checked against the integration guide PayFast gives you with your merchant
> account. The questions to ask them are at the end. The code keeps each of these in one place
> (`lib/server/payments/payfast.ts`), so a correction is a small change.

## What you need from PayFast

1. **A merchant account.** Apply at gopayfast.com (Merchant sign-up) or through your bank, if it partners with PayFast.
   - Approval is a KYC review. Expect to provide:
     - your CNIC;
     - an NTN (for a company: its registration documents, SECP certificate and the directors' CNICs);
     - a bank account in the business's name, with a bank letter or a cancelled cheque;
     - the website's URL, with its return policy, privacy policy, contact details and prices visible.

     BDH already has `/return-policy`, `/privacy-policy` and `/contact`. Confirm the exact list with PayFast: it was not readable online.
2. **Sandbox (UAT) credentials** first: a **Merchant ID** and a **Secured Key** for the test environment. Then, after approval, separate **live** credentials. The Secured Key is a secret, like a password.
3. **Payment methods enabled on your merchant ID.** Ask PayFast to enable:
   - cards (Visa, Mastercard, UnionPay);
   - bank accounts (direct debit or online banking);
   - Easypaisa;
   - JazzCash.

   Each may need its own activation.

4. **Fees and settlement.** Not published. A third-party review reports settlement on T+1 to T+2 and a fee (MDR) quoted per merchant. Get both in writing, per method.

## Setup: who does what

**You (the shop owner):**

1. Open the PayFast merchant account and pass KYC. Ask for UAT (sandbox) credentials.
2. Give PayFast these URLs if they ask to register them. The code also sends them with every payment.
   - Notice (IPN, server to server): `https://www.bharawandihatti.com/api/payments/payfast/notify`
   - Success return: `https://www.bharawandihatti.com/payment/success`
   - Failure return: `https://www.bharawandihatti.com/payment/failed`
   - The mobile app's returns: `https://www.bharawandihatti.com/payment/app/success` and `https://www.bharawandihatti.com/payment/app/failed`
   - Whitelist IP / domain: your Vercel domain. Ask whether the status API needs an IP whitelist: Vercel has no fixed outgoing IP on standard plans. That is a question for PayFast.
3. In Vercel → Settings → Environment Variables (never in Git):
   - **The switch:** online payment stays off, whatever keys are set, until `PAYFAST_ENABLED=true`. Set it per
     environment when that environment's keys are in and tested; set it back to `false` (or remove it) to turn
     online payment off at once: checkout offers cash on delivery only, `/payments/start` refuses, and orders
     still awaiting payment are released at their deadline.
   - **Which ways to pay:** `PAYFAST_METHODS`, comma-separated, of `card`, `easypaisa`, `jazzcash` (default all three).
     A way left out disappears from checkout and is refused by order create and `/payments/start`.
   - **Preview** (and locally, in `.env.local`):
     - `PAYFAST_ENABLED=true` once the sandbox keys are in
     - `PAYFAST_ENV=sandbox` (it was `PAYFAST_MODE`, which is no longer read)
     - `PAYFAST_MERCHANT_ID` and `PAYFAST_SECURED_KEY`: the sandbox ones.
   - **Production**:
     - `PAYFAST_ENABLED=true` only once PayFast has approved the shop and the live checklist below is done
     - `PAYFAST_ENV=live`
     - `PAYFAST_MERCHANT_ID` and `PAYFAST_SECURED_KEY`: the live ones.
     - `CRON_SECRET`: `openssl rand -hex 32`.
   - Optional: `PAYFAST_MERCHANT_NAME` (shown on PayFast's page) and `PAYMENT_TIMEOUT_MINUTES` (default 30).
   - The server refuses live keys anywhere but Vercel's Production environment, and sandbox keys inside it. A test payment can never approve a real order.
4. Test every method in the sandbox (the checklist below) before switching Production to live.

**The code (already in this branch):**

- A provider-agnostic layer: `lib/server/payments/types.ts` (the interface) and `payfast.ts` (the adapter).
- The backend routes: `lib/server/backend/controllers/payments.ts`.
- The checkout choice, the result pages, the admin views, the database (migration `20261115000010`) and the tests.

## How a payment works

```
Checkout ──POST /api/orders (paymentMethod payfast_*)──▶ order: payment_status pending_payment,
   │                                                     stock reserved, deadline now + 30 min
   ├─POST /api/payments/start──▶ server: new attempt (basket BDH-<order>-<random>), amount = orders.total,
   │                              GetAccessToken (secured key, server only) ─▶ { action, fields }
   └─browser posts the form ─▶ PayFast hosted page (card / bank / Easypaisa / JazzCash)
                                   │
         PayFast's notice ─────────┤──▶ /api/payments/payfast/notify ─┐
         customer's return ────────┘──▶ /payment/success|failed ──────┤ (POST /api/payments/return)
                                                                      ▼
            1. validation_hash = sha256(basket|secured key|merchant id|err_code), constant-time compare
            2. the basket is one of ours
            3. PayFast's status API (its own bearer token) re-read: same basket, success code,
               amount == the attempt's amount == orders.total, currency PKR
            4. mark_payment_paid (row lock): order paid, status Approved; replay = no-op
```

The step-by-step set-up, the sandbox test and going live are in `docs/PAYFAST.md`.

- **Not finished yet** (PayFast's codes `001` pending, `002` time out, and `79`, logged `code_79_needs_review`): a signed notice with one of them leaves the attempt open, neither paid nor failed. The result page says "Payment still processing" and offers no second payment.
- **At the deadline**, each attempt nothing was heard about is looked up at PayFast by its basket (`/transaction/basket_id/<basket>`) before the order is released: a lost notice and a closed tab still pay the order when PayFast confirms the full amount. Not paid, not found or PayFast unreachable: the order is released as before, and a later notice is flagged `paid_late`.
- **The status API's token** carries `customer_ip`, which PayFast's reference requires: the customer's address on their own calls, the server's on PayFast's notice and the deadline check.
- **PayFast's refusals** (its code and message, never a key or a token) are kept in `payment_events.detail`, so a failed sandbox start shows what to fix.

- **The amount** always comes from the database: `orders.total` is the bill's total (`lib/bill.ts`), with discounts, bulk, delivery and the rounding adjustment, rounded to whole rupees. The browser never sends an amount for a payment. TXNAMT is exactly that total.
- **A return address alone never pays.** The result page hands PayFast's fields to the server, which believes them only once PayFast's status API confirms them. This also covers a lost notice.
- **Idempotent.** A replayed notice finds the attempt already paid and changes nothing. One PayFast transaction can belong to one attempt only, and one paid payment per order is a unique index.

## The mobile app

The customer app (`bdh-app`) offers the same ways to pay, behind the same switch. PayFast's page opens from a form the browser posts, and the app's in-app browser can only open an address, so two pages of the website stand between them (`lib/server/payments/app.ts`):

```
App ──POST /api/orders (paymentMethod payfast_*)──▶ order as above, marked in payment_events as the app's
 ├─POST /api/payments/start (X-App-Platform) ─▶ { reference, redirectUrl }
 └─in-app browser ─▶ /payment/open?s=…  posts the form ─▶ PayFast hosted page
                          customer's return ─▶ /payment/app/success|failed  steps 1 to 4 above, on the server
                                                  └─▶ bdh://payment/<order>  opens the app again
App ──POST /api/payments/status { check: true }──▶ the order's payment status: the only answer the app believes
```

- **The link** (`redirectUrl`) carries PayFast's form encrypted (AES-256-GCM; its key is derived from the secured key), because the form holds the customer's email and phone and PayFast's one-time token, and addresses end up in logs and histories. It works for 10 minutes and posts to the configured PayFast host only. Changed or old, it answers "This payment link has expired".
- **The way back:** `/payment/app/<result>` checks PayFast's fields itself, then opens `bdh://payment/<order>` in the app, with a "Back to the BDH app" button for browsers that ask for a tap first. The app gets the order's number, never PayFast's fields and never a result.
- **Nothing the browser says is believed**, as on the website: any app can open `bdh://`, and a customer can close the browser at any moment. The app asks `POST /api/payments/status`. With `check: true` the server first looks an open attempt up at PayFast by its basket, as it does at the deadline, so a lost notice and a closed browser don't keep a paid order waiting. `processing: true` in the answer means that the bank hasn't finished (PayFast's `001`, `002`, `79`): no second payment is offered.
- Both pages load nothing else: no Meta Pixel, no script from elsewhere. They are never cached or indexed.
- **For PayFast:** if they register return addresses, the app's are `https://www.bharawandihatti.com/payment/app/success` and `https://www.bharawandihatti.com/payment/app/failed`. The notice's is the same as the website's.

## Statuses

`orders.payment_status`, null for cash on delivery:

| Status            | Meaning                                     | Order                                  |
| ----------------- | ------------------------------------------- | -------------------------------------- |
| `pending_payment` | Placed, waiting for PayFast. Stock held.    | Pending; staff can't move it along.    |
| `paid`            | Confirmed by PayFast's status API.          | **Approved** automatically.            |
| `failed`          | The deadline passed after a failed attempt. | Cancelled; stock and revenue released. |
| `cancelled`       | The customer cancelled.                     | Cancelled; stock and revenue released. |
| `expired`         | The deadline passed with no payment.        | Cancelled; stock and revenue released. |

Each attempt is a row of `payments`, with status `initiated`, `paid`, `failed`, `cancelled` or `expired`, plus two flags:

- `paid_duplicate`: a second capture on an order already paid. **Refund it.**
- `paid_late`: a capture after the order was released. **Refund it, or call the customer.**

The admin's order page lists the attempts with PayFast's references. `payment_events` logs every step: references, outcomes and reason codes, never keys.

**How payment and approval interact:**

- A paid online order is Approved at once.
- It gets **no** WhatsApp Confirm / Cancel message, because cancelling a paid order needs a refund. The WhatsApp flow is unchanged for cash on delivery.
- Meta's Purchase (Pixel and Conversions API) is sent when the payment is confirmed, not when the order is placed.
- The mobile app's orders send Meta nothing, paid online or not. The payment's confirmation (PayFast's notice, the customer's return) carries no app header, so an online order placed in the app is marked when it is placed: a `payment_events` row, source `start`, outcome `placed`, detail `app` (`recordAppOrder`; read by `lib/server/payments/paid.ts` `whenPaid`).
- The rider message says "paid online", or "NOT PAID YET: do not deliver".

**Failures, retries and the deadline:**

- A declined or cancelled attempt leaves the order open until its deadline. The customer can **Try paying again** (a new attempt, at most 5) or **Cancel the order** (stock and cart come back).
- At the deadline the order is released. This happens whenever the order is looked at, whenever anyone checks out, and once a day by Vercel Cron (`/api/cron/payments-expire`, `vercel.json`).
- On Vercel Pro you can run the cron more often. Change the schedule to `*/15 * * * *`. The Hobby plan allows one run a day, and a more frequent schedule makes deployments fail.

## Security measures

- **Keys:** server-only env vars, never in the browser bundle, never in Git, never logged. The browser receives only PayFast's one-time access token for that payment.
- **CSP:** `form-action` allows the site and the configured PayFast host only (`next.config.mjs`).
- **Validation and limits:**
  - JSON bodies are capped at 8 kB.
  - Notices are rate-limited per address.
  - Customers' payment calls are rate-limited per address.
- **Authorization:** only the order's own customer (their session) or guest (the token of their order link, sent in the body, never in an address) can start, read or cancel its payment. Anyone else gets the same 404 as for a missing order.
- **Order integrity:** staff can't change an online order's method or amounts, nor move it along before it is paid.
- **Pixel:** sends nothing while PayFast's fields are in the address, and the result page removes them at once.
- **HTTPS:** live mode calls PayFast over https only. Vercel serves the site over https with HSTS.

## Testing

| Where                                | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Automated (CI and local)             | `lib/server/__tests__/payfast.test.ts` (hash, config guards, form, status parsing); `supabase/tests/database/online_payments.test.sql` (idempotency, duplicates, late captures, release); `e2e/payments.spec.ts` against the PayFast mock (`scripts/parity/lib/mock-payfast.ts`). The e2e suite covers each method, decline, cancel, a closed tab and the deadline, retry, an already-paid order, forged, unsigned, tampered and replayed notices, another customer's order, return-URL-only, no key in the bundle, the CSP, and the mobile app's link, its return page and its status check (also `payments-app.test.ts` and `payments-paid.test.ts`). |
| Your sandbox run (before going live) | With the sandbox keys on a preview or local build:                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

1. Pay by card, by Easypaisa and by JazzCash with PayFast's test accounts.
2. Decline once, and cancel once.
3. Close the tab on PayFast's page, then wait for the deadline.
4. Check each order and its attempts on the admin's order page.
5. In PayFast's portal, confirm each transaction and its amount. |

## Going live checklist

- [ ] Merchant account approved; Card, Bank account, Easypaisa and JazzCash enabled on the live merchant ID.
- [ ] Sandbox tests above all passed. PayFast's real field names, codes and status API confirmed, and `payfast.ts` adjusted if they differ.
- [ ] Production env: `PAYFAST_ENV=live`, live `PAYFAST_MERCHANT_ID`, `PAYFAST_SECURED_KEY`, and `CRON_SECRET`. Preview env: sandbox keys only.
- [ ] Notice and return URLs registered with PayFast (if required), on the https production domain.
- [ ] One small real payment, then a refund, from the PayFast portal.
- [ ] Privacy policy and FAQ reviewed (both updated in this branch).
- [ ] Someone checks the admin's orders for `paid_duplicate` / `paid_late` attempts, and refunds them.

## Refunds

Refunds are made in PayFast's merchant portal (this site moves no money back). Then, on the order's page in
the admin, the paid attempt has **Record a refund**: the amount (more than 0, at most what was paid, to the
paisa) and a note (why, PayFast's refund reference). It is stored on the attempt (`payments.refund_amount`,
`refund_note`, `refunded_at`, `refund_recorded_by`; migration 20261117000003) with a `payment_events` row
(source `admin`), and shown under the attempt. Recording again corrects it. Only staff with the Orders
section (`order.update`): `POST /orders/:id/payments/:reference/refund`.

## Questions for PayFast support

1. The current integration guide (PDF) for hosted checkout:
   - GetAccessToken and PostTransaction fields;
   - is `SIGNATURE` required, and how is it built?
   - TXNAMT format: whole rupees or 2 decimals?
2. The notice (IPN):
   - GET or POST?
   - which fields exactly?
   - is `validation_hash` = sha256(basket_id|secured_key|merchant_id|err_code)?
   - does PayFast retry when the site doesn't answer 200?
   - from which IP addresses does it come?
3. The transaction status API:
   - URL and port (8443?), and the token request;
   - the lookup **by basket id** (used when a notice is lost and the customer closed the tab): its answer's fields, one record or a list?
   - the full list of status and error codes, including "cancelled by the customer";
   - does it need an IP whitelist?
4. Can the hosted page open directly on Card, Easypaisa or JazzCash (a field to pre-select the method), or does it always list every method enabled?
5. Refunds: is there an API, or only the portal? How long do they take for cards and for wallets?
6. Fees (MDR) per method, settlement time, minimum and maximum amounts, chargebacks.
7. Separate sandbox and live credentials, and the test cards and test wallet numbers for the sandbox.
8. Does PostTransaction redirect to another PayFast host? If so, its origin must be added to the CSP's `form-action`.
