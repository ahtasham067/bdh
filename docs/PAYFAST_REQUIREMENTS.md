# PayFast Pakistan: requirements and plan

What BDH needs to take card, bank account, Easypaisa and JazzCash payments through **PayFast Pakistan**:
the State Bank of Pakistan licensed gateway of APPS, now trading as **Premier PayFast**. This is not
PayFast South Africa (payfast.co.za); nothing here comes from its documentation or packages.

**Legend:**

- **[YOU]**: something you do (forms, documents, dashboards, emails to PayFast).
- **[CLAUDE]**: something Claude Code can do in this repository.
- **UNVERIFIED**: not stated on PayFast's official pages read on 2026-11-16. Treat it as a question
  for PayFast (section g), never as a fact.

Secrets (the Secured Key, any hash key, `CRON_SECRET`) are typed only into Vercel's environment
variables or your local `.env.local`, never into a chat, a commit, an issue or a document. Values
below are placeholders.

## Sources

Read in a browser on 2026-11-16. `gopayfast.com`, `apps.net.pk` and `gopayfast.com/docs/` now redirect
to `premierpayfast.com`, which gives the same contacts (`cs@gopayfast.com`, +92 21 37133278).

| Page                                         | What it gives                                                                                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| https://premierpayfast.com/                  | SBP "Licensed PSP & MSP"; Raast QR, cards, bank transfers, mobile wallets, Google Pay                                                          |
| https://premierpayfast.com/developers/       | The API reference: the merchant-side (direct) API only, see "What the official reference covers"                                               |
| https://premierpayfast.com/onecheckout/      | The hosted checkout product: Visa, Mastercard, UnionPay, PayPak, local wallets, RaastPay; "Sandbox for testing", "Real-time webhooks", plugins |
| https://premierpayfast.com/faqs/             | Payment methods, setup fee, settlement time, onboarding steps and timeline, NTN rule, refunds                                                  |
| https://premierpayfast.com/signup/           | The merchant sign-up form and its fields                                                                                                       |
| https://premierpayfast.com/security/         | PCI-DSS, fraud monitoring ("Premier PayFast Guardian"); no technical rules                                                                     |
| `gopayfast.com/pricing/` (old pricing page)  | Now redirects to the home page: **no MDR rates are published today**                                                                           |
| Footer "Developers" link (`/wp-content/...`) | "Page not found"                                                                                                                               |

### What the official reference covers

The developer page documents a **direct API**, where the merchant's own server sends the card, account
or wallet details. Its endpoints:

- `/token` for authentication;
- `/customer/validate` and `/transaction` (an on-the-fly charge);
- `/transaction/token`, `/transaction/tokenized` and the recurring and instrument endpoints;
- status, refund, capture and void.

It does **not** document the **hosted checkout**: the redirect where the customer types their card or
wallet details on PayFast's own page, PayFast's notification (IPN) to the merchant, or the return URLs.
That hosted flow is what BDH needs and what the existing code implements. Its specification has to
come from PayFast (section g, question 1).

BDH should **not** use the direct API. With it, card numbers and CVVs would pass through BDH's server,
which puts the whole site in PCI-DSS scope. The hosted checkout keeps BDH out of it: BDH never sees a
card number, CVV or wallet PIN.

Facts the official reference does give, which apply to any integration:

- **Credentials:** "After you sign up, PayFast issues two credentials": `MERCHANT_ID` and `SECURED_KEY`,
  to be kept server-side. A separate key "issued separately at onboarding" signs the direct API's
  `secured_hash` (HMAC-SHA256).
- **Authentication:** `POST <BASE_URL>/token` (form-encoded) with `merchant_id`, `secured_key`,
  `grant_type=client_credentials` and `customer_ip` ("IP address of the end user", required). It
  answers `token`, `refresh_token`, `code`, `message` and `expiry` (seconds). Every other call sends
  `Authorization: Bearer <token>`.
- **Status:** `GET <BASE_URL>/transaction/<transaction_id>`, or **by basket ID** via
  `/transaction/basket_id/<basket_id>`. The response carries `status_code`, `status_msg`, `basket_id`,
  `transaction_id` and `code`.
- **Refund:** `POST <BASE_URL>/transaction/refund/<transaction_id>` with `txnamt`, `refund_reason` and
  `customer_ip`, for a full or partial refund of a settled transaction.
- **Codes** (in `code` / `status_code`): `00` "Processed OK", `79` "Alternate success response",
  `001` "Pending" and `002` "Time out". Failures include `97` insufficient balance, `106` limit
  exceeded, `13` invalid amount, `14` / `15` card details, `54` card expired, `55` invalid OTP or PIN,
  `423` try again later and `9000` "Rejected by FRMS".
- **Amounts** in the examples are written with two decimals (`txnamt=100.00`).
- **`BASE_URL` is never given**, neither for the sandbox nor for live.

## What the project already has

`main` has no payment code. It is all on the branch `feature/brand-browse-ci-payfast`, built before
the official site could be read: it follows the hosted checkout flow as open-source PayFast Pakistan
modules use it. While the `PAYFAST_*` variables are unset, checkout offers cash on delivery only, so
the code is safe to merge before PayFast is ready. `docs/PAYMENTS.md` describes the design.

**Reuse as it is:**

- **Checkout and statuses:** the checkout's payment choice (`lib/payments.ts`): `cod`,
  `payfast_card`, `payfast_easypaisa` and `payfast_jazzcash`.
  - An online order starts as `orders.payment_status = pending_payment`, with its stock reserved and a
    deadline (`PAYMENT_TIMEOUT_MINUTES`, default 30).
  - It ends as `paid` (the order turns **Approved**), or `failed` / `cancelled` / `expired`, which
    give back its stock and revenue.
  - Each attempt is a `payments` row (`initiated`, `paid`, `failed`, `cancelled`, `expired`) flagged
    `paid_duplicate` or `paid_late` when it needs a refund. `payment_events` is the audit log.
  - All of it is in migration `20261115000010_online_payments.sql`, with `mark_payment_paid`
    (idempotent, row lock) and `release_unpaid_order`.
- **The amount:** `orders.total`, worked out only by the server (`lib/bill.ts` on `lib/money.ts`).
  Lines, discounts and delivery are added up in integer paisa. Only the final total is rounded, to the
  nearest whole rupee (.50 up), and the difference is its own "Rounding adjustment" line. So the total
  is always whole rupees, and a total of ₨0 is refused. The browser never sends an amount for a payment.
- **The payment layer:** a provider interface (`lib/server/payments/types.ts`) with one adapter,
  `lib/server/payments/payfast.ts`. Every PayFast-specific endpoint, field and code is in that one file.
- **Routes:**
  - `POST /api/payments/start`: a new attempt, with basket ID `BDH-<order id>-<10 hex>` and at most 5
    attempts per order.
  - `/api/payments/payfast/notify` (GET or POST): the notification URL. Rate-limited, body capped at
    8 kB.
  - `POST /api/payments/return`: the result page hands back PayFast's fields.
  - `/api/payments/status` and `/api/payments/cancel`.
  - `/api/cron/payments-expire`: Vercel Cron with `CRON_SECRET`, daily in `vercel.json`.
- **Pages:** `/payment/success`, `/payment/failed` and `/payment/cancelled` (`app/payment/[result]`),
  where PayFast sends the customer back. Each asks the server what really happened. When a payment
  didn't go through, the page offers "Try paying again" and "Cancel the order".
- **Admin:** the order page shows the payment method, status and every attempt with PayFast's
  references. Lists filter by payment status. Staff can't change an online order's method or amounts,
  nor move it along before it is paid. The rider message says "paid online" or "NOT PAID YET".
- **Security:**
  - Keys are server-only, never in the bundle or logs.
  - The CSP's `form-action` allows only the PayFast host.
  - Live keys are refused outside Vercel Production, and sandbox keys inside it.
  - Only the order's customer, or the guest with the order's token, can start, read or cancel its
    payment.
  - The Meta Pixel sends nothing while PayFast's fields are in the address.
  - A paid online order gets no WhatsApp Confirm / Cancel message. Meta's Purchase is sent only once
    the payment is confirmed.
- **Tests:** Jest (`lib/server/__tests__/payfast.test.ts`), pgTAP (`online_payments.test.sql`), and e2e
  (`e2e/payments.spec.ts`) against a PayFast mock (`scripts/parity/lib/mock-payfast.ts`).

**Unconfirmed or missing:**

| Area                        | In the code now                                                                                                                                                                                      | Official status                                                                                                             |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Hosts                       | `https://ipguat.apps.net.pk` (sandbox), `https://ipg1.apps.net.pk` (live)                                                                                                                            | UNVERIFIED (the reference names no host; `ipguat` exists but answers 401 at its root)                                       |
| Hosted checkout token       | `POST /Ecommerce/api/Transaction/GetAccessToken` with `MERCHANT_ID`, `SECURED_KEY`, `BASKET_ID`, `TXNAMT`, `CURRENCY_CODE`                                                                           | UNVERIFIED (not documented)                                                                                                 |
| Hosted checkout form        | Posts to `/Ecommerce/api/Transaction/PostTransaction` with `TOKEN`, `PROCCODE=00`, `TRAN_TYPE=ECOMM_PURCHASE`, `ORDER_DATE`, `SUCCESS_URL`, `FAILURE_URL`, `CHECKOUT_URL`, a random `SIGNATURE`, ... | UNVERIFIED (not documented)                                                                                                 |
| Amount format               | Whole rupees (`1250`)                                                                                                                                                                                | UNVERIFIED for the hosted checkout; the direct API's examples use two decimals (`100.00`)                                   |
| Notification (IPN)          | Reads `basket_id`, `err_code`, `transaction_id`, `validation_hash`; checks `sha256(basket_id\|secured_key\|merchant_id\|err_code)` in constant time                                                  | UNVERIFIED (not documented: fields, method, hash, retries, source IPs)                                                      |
| Status check                | `<host>:8443/api/token`, then `GET /api/transaction/<transaction id>`; sends no `customer_ip`                                                                                                        | Paths follow the official `/token` and `/transaction/<id>`; the base URL and port are UNVERIFIED; `customer_ip` is required |
| Status by basket ID         | **Missing**: an order whose notification is lost, and whose customer closed the tab, has no transaction ID to check, so it is released at its deadline                                               | Officially available: `/transaction/basket_id/<basket_id>`                                                                  |
| Success codes               | `00` and `000` mean paid; everything else is a failure                                                                                                                                               | Official: `00` and `79` are success, `001` pending, `002` time out; `000` is not in the official list                       |
| Choosing the method         | The customer picks Card, Easypaisa or JazzCash at BDH's checkout, but nothing tells PayFast; its page may list every method                                                                          | UNVERIFIED whether the hosted page can open on one method                                                                   |
| Refunds                     | By hand in PayFast's portal (the admin sees `paid_duplicate` / `paid_late`)                                                                                                                          | An official refund API exists; the portal is UNVERIFIED                                                                     |
| Outgoing IP                 | Vercel functions have no fixed outgoing IP on standard plans                                                                                                                                         | UNVERIFIED whether PayFast whitelists caller IPs                                                                            |
| Domain and URL registration | The code sends the return and notification URLs with every payment                                                                                                                                   | UNVERIFIED whether PayFast also needs them registered, or a domain whitelisted                                              |

## a. What you must prepare and apply for

BDH applies as a **sole proprietorship**.

1. **[YOU] NTN.** Make sure you have an active NTN. The official FAQ says: "a valid NTN is mandatory
   for all merchants, including individuals". Whether PayFast wants the business name (Bharawan Di
   Hatti) on the NTN record: UNVERIFIED.
2. **[YOU] Bank account for settlements.** Have a bank account ready for PayFast to pay into, and its
   details (IBAN, title). Settlements arrive on "a T+2 working day cycle (excluding weekends and public
   holidays)" (official FAQ). Whether it must be a business account, in the business's name or in
   yours, and at which banks: UNVERIFIED.
3. **[YOU] KYC documents.** The official pages don't list the documents. An older version of PayFast's
   own FAQ, no longer online and seen only in a search engine's copy, asked for an NTN, a CNIC and a
   recent utility bill. Have these ready, and ask PayFast for the current list for a sole proprietor:
   UNVERIFIED. Typical extras to ask about: a bank letter or cancelled cheque, and proof of the
   business address.
4. **[YOU] The website, ready for review.** `https://www.bharawandihatti.com` live over HTTPS, with
   prices, the cart and checkout visible, and these pages:
   - `/return-policy`
   - `/privacy-policy` (it already names PayFast as the online payment processor)
   - `/contact` (phone, WhatsApp, the outlets)
   - `/faq`

   There is no Terms and Conditions page. Whether PayFast reviews the site, and what it requires
   (terms, a refund policy, a delivery policy, the company name in the footer): UNVERIFIED. Ask before
   applying, and Claude can add any missing page.

5. **[YOU] Sign up** at https://premierpayfast.com/signup/. The form asks for:
   - Full name, phone number and email ("Please use the same email address throughout the signup
     process").
   - Company name and Company URL: `https://www.bharawandihatti.com`.
   - Province: Punjab. City: Others (Sahiwal isn't listed).
   - Payment volume: your expected monthly online sales.
   - Business type: **Sole Proprietorship**.
   - Business category: "Variety Shop / Convenience Store" or "Others" (stationery isn't listed).
   - Payment solution: **Merchant Payment Gateway**.
   - Additional information, for example: "Online stationery shop. We need the **hosted checkout**
     (redirect) for cards, bank accounts, Easypaisa and JazzCash, sandbox credentials first, and the
     hosted checkout integration guide."

   The form has a reCAPTCHA, which you complete yourself.

6. **[YOU] KYC with PayFast.** Per the official FAQ, after the form you "Get contacted by the team",
   with a "Timeline: 3–4 working days (including KYC)". Send the questions in section g in that first
   conversation.
7. **[YOU] Fees.**
   - Official FAQ: "One-time setup fee: PKR 20,000 (non-refundable)" and "No monthly or annual
     charges".
   - The MDR (percentage per transaction) for each method is **not published** today. Figures that
     appeared on PayFast's old pricing page are UNVERIFIED and may be out of date. Get your rates in
     writing, per method: card (local and international), bank account, Easypaisa, JazzCash.
8. **[YOU] Sandbox credentials.** Ask for the sandbox Merchant ID and Secured Key, the sandbox base
   URLs and the test cards and wallets. Put them into Vercel and `.env.local` yourself (section c).
9. **[CLAUDE] Adapt and test.** With the guide PayFast sends, Claude corrects `payfast.ts` (section f)
   and runs the sandbox test plan with you (section e).
10. **[YOU] Live credentials.** Ask for them once the sandbox tests pass. Whether PayFast requires
    proof of successful test transactions first: UNVERIFIED. Then switch Production to live (section c).

## b. What PayFast must give you

| Item                                                                                                           | Official?                                                                              |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **Merchant ID** (`MERCHANT_ID`)                                                                                | Yes: issued after sign-up                                                              |
| **Secured Key** (`SECURED_KEY`), a secret                                                                      | Yes: issued after sign-up                                                              |
| Separate sandbox and live credentials                                                                          | UNVERIFIED (the reference mentions no sandbox; OneCheckout says "Sandbox for testing") |
| The hash key "issued separately at onboarding" (HMAC-SHA256)                                                   | Yes, for the direct API; UNVERIFIED whether the hosted checkout uses it                |
| **The hosted checkout integration guide**: token call, form fields, return and notification calls, hash, codes | Not public: ask for it                                                                 |
| The sandbox and live **base URLs** of the payment API and of the status API (`BASE_URL`)                       | Not public: ask for them                                                               |
| Where the credentials are shown (a merchant portal or dashboard), and its login                                | UNVERIFIED                                                                             |
| The merchant name shown on the payment page                                                                    | UNVERIFIED (the code sends `MERCHANT_NAME`, default "Bharawan Di Hatti")               |
| Test cards and test Easypaisa / JazzCash accounts for the sandbox                                              | UNVERIFIED                                                                             |
| Which methods are enabled on your merchant ID: cards, bank accounts, Easypaisa, JazzCash (Raast optional)      | Methods are official (FAQ); per-merchant activation is UNVERIFIED                      |
| Your MDR per method, the settlement account and cycle, the transaction limits                                  | Settlement T+2 working days is official; MDR and limits UNVERIFIED                     |
| How to refund (API or portal) and the refund time                                                              | Refund API and "7–21 working days, depending on the issuing bank" are official         |
| Support contacts                                                                                               | Official: `cs@gopayfast.com`, +92 21 37133278, WhatsApp +92 300 8231674                |

## c. Environment variables

Names only. The code already reads all of these (`.env.example` documents them). Values are typed by
you, in the places below, never into Git or a chat.

| Variable                  | Secret? | Vercel Production                                                             | Vercel Preview          | Local `.env.local`      | GitHub |
| ------------------------- | ------- | ----------------------------------------------------------------------------- | ----------------------- | ----------------------- | ------ |
| `PAYFAST_ENV`             | No      | `live`                                                                        | `sandbox`               | `sandbox`               | No     |
| `PAYFAST_MERCHANT_ID`     | No      | the live Merchant ID                                                          | the sandbox Merchant ID | the sandbox Merchant ID | No     |
| `PAYFAST_SECURED_KEY`     | **Yes** | the live Secured Key                                                          | the sandbox Secured Key | the sandbox Secured Key | No     |
| `PAYFAST_MERCHANT_NAME`   | No      | optional                                                                      | optional                | optional                | No     |
| `PAYMENT_TIMEOUT_MINUTES` | No      | optional (default 30)                                                         | optional                | optional                | No     |
| `CRON_SECRET`             | **Yes** | `openssl rand -hex 32`                                                        | not needed              | not needed              | No     |
| `PAYFAST_STATUS_API_BASE` | No      | only if PayFast's guide gives a status base URL other than the code's default | same, sandbox           | leave unset             | No     |
| `PAYFAST_API_BASE`        | No      | only if PayFast's guide gives a payment host other than the code's default    | same, sandbox           | leave unset             | No     |

- **[YOU]** Add them in Vercel → the project → Settings → Environment Variables. Scope each value to one
  environment: live values to **Production only**, sandbox values to **Preview** (and Development).
  The server refuses live keys outside Production, and sandbox keys inside it.
- **GitHub needs none of them.** CI runs against the PayFast mock with fake keys. `deploy.yml` gets
  Production's variables from Vercel itself (`vercel pull` before `vercel build`). That matters because
  `next.config.mjs` reads `PAYFAST_ENV` and `PAYFAST_API_BASE` at build time for the CSP's
  `form-action`.
- **Possibly more, UNVERIFIED:** if PayFast's hosted checkout needs the separate hash key, Claude adds
  one more secret variable (for example `PAYFAST_HASH_KEY`), documents it in `.env.example`, and you
  add it the same way.
- `NEXT_PUBLIC_SITE_URL` must be `https://www.bharawandihatti.com` in Production. The return and
  notification URLs the code sends PayFast are built from it.

## d. URLs to register with PayFast

The code sends these with every payment. Give them to PayFast too, if its onboarding asks for them:

| Purpose                                                   | URL                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------ |
| Website (for the review)                                  | `https://www.bharawandihatti.com`                                  |
| Notification / IPN (server to server; the `CHECKOUT_URL`) | `https://www.bharawandihatti.com/api/payments/payfast/notify`      |
| Success return (the customer's browser)                   | `https://www.bharawandihatti.com/payment/success`                  |
| Failure return (the customer's browser)                   | `https://www.bharawandihatti.com/payment/failed`                   |
| Return policy, privacy policy, contact                    | `/return-policy`, `/privacy-policy`, `/contact` on the same domain |

- `/payment/cancelled` (`https://www.bharawandihatti.com/payment/cancelled`) is ready as a return page
  too. The code doesn't send it today, because no cancel URL field is known. Register it if PayFast has
  one (question 14).
- UNVERIFIED: whether PayFast needs these registered at all, a separate cancel URL, a whitelisted
  domain, or `www` versus `bharawandihatti.com` exactly. Keep one canonical host (`www`), and keep the
  apex redirecting to it.
- The notification URL answers both GET and POST, form or JSON. Whether PayFast retries it until it
  gets a 200 is UNVERIFIED.

## e. Sandbox test plan

Run it on a Vercel Preview deployment, or locally (`npm run dev`), with the sandbox keys in that
environment only. For each payment, write down the basket ID, PayFast's transaction ID, and what the
order, the admin's order page and PayFast's portal show.

1. **[CLAUDE]** Check that the token call and the form post work with the sandbox keys, and that the
   CSP allows the host the form actually lands on, including any redirect after it.
2. **[YOU + CLAUDE]** One successful payment each by **card**, **bank account**, **Easypaisa** and
   **JazzCash**, with PayFast's test details. Each order should turn **Approved**, with its attempt
   `paid`. Use one order with a **rounding adjustment** (a total that rounded), so the amount format is
   proved.
3. **[YOU + CLAUDE]** A **declined** card, then **Try paying again** and pay: the same order ends
   `paid`, with one failed attempt and one paid attempt.
4. **[YOU]** **Cancel** on PayFast's page, and cancel from BDH's page: the stock comes back and the
   order is cancelled.
5. **[YOU]** **Close the tab** on PayFast's page after paying, before the return. The notification
   alone must pay the order. Then the same without a notification (ask PayFast whether the sandbox can
   withhold one): the status check by basket ID must find it before the deadline releases it.
6. **[CLAUDE]** **Notification checks:** a replayed notification changes nothing; a forged or tampered
   one (wrong hash, wrong basket, wrong amount) is refused; a notification for another customer's order
   pays nothing it shouldn't.
7. **[YOU + CLAUDE]** **Pending and time-out codes** (`001`, `002`), if the sandbox can produce them:
   the order must stay pending, not fail.
8. **[YOU]** **Wait out the deadline** (30 minutes) on an unpaid order: it expires, its stock comes
   back, and the daily cron or the next checkout releases it.
9. **[YOU + CLAUDE]** **Refund** one sandbox payment (API or portal, per PayFast's answer) and confirm
   the status afterwards.
10. **[YOU]** Check every transaction and amount against PayFast's sandbox portal or report.
11. **[CLAUDE]** Run the automated suites again with the mock updated to PayFast's real fields: `npm
   test`, `supabase test db`, `npm run test:e2e`.

**Going live [YOU]:** switch Production to the live keys and `PAYFAST_ENV=live`, then redeploy (steps: `docs/PAYFAST.md`). Make
one small real payment by card and one by wallet, refund one, and watch the admin's orders for
`paid_duplicate` / `paid_late` attempts in the first weeks.

## f. Code changes needed, in order

1. **[CLAUDE]** Merge `feature/brand-browse-ci-payfast` into `main` through its pull request. Online
   payments stay off until the `PAYFAST_*` variables are set, so this is safe before PayFast is ready.
2. **[CLAUDE]** When PayFast's hosted checkout guide arrives, correct `lib/server/payments/payfast.ts`
   to it:
   - the sandbox and live hosts;
   - the token call;
   - the form's action and fields (`ORDER_DATE` format, `SIGNATURE`, `VERSION`, `PROCCODE`, `TRAN_TYPE`);
   - the amount format (whole rupees or two decimals);
   - the notification's fields and its hash.

   Update the mock (`scripts/parity/lib/mock-payfast.ts`) and the tests to match.

3. **Done** (branch `fix/leopards-errors-payfast-env`). Status by basket ID (`/transaction/basket_id/<basket_id>`, official):
   - use it when a return or notification has no transaction ID;
   - use it before an expired order is released, so a paid order whose notification was lost is never
     cancelled.
4. **Done for `001`, `002` and `79`** (open, `79` flagged for review; `000` still accepted until the guide says otherwise). Codes per the official table:
   - treat `79` as paid only if PayFast confirms it applies to the hosted checkout, and drop `000`
     unless the guide lists it;
   - keep `001` (pending) and `002` (time out) as "not yet", not failed.
5. **Done:** the customer's address on their own calls, the server's otherwise. Add `customer_ip` to the status API's `/token` call, as the official reference requires.
   Which IP to send for a server-side check (the customer's, stored at start, or the server's) is a
   question for PayFast.
6. **[CLAUDE]** The method choice: if PayFast's page can open on one method, send the customer's choice.
   Otherwise, show one "Pay online (card, bank, Easypaisa, JazzCash)" option instead of three.
7. **[CLAUDE]** Notification hardening per the guide: its source IPs, if PayFast publishes them; its
   method; its retry rule (answer 200 only once handled, as now).
8. **[CLAUDE]** Only if PayFast requires a fixed outgoing IP: decide with you between Vercel's fixed-IP
   option (plan and cost UNVERIFIED) and a small fixed-IP relay for PayFast's calls.
9. **[CLAUDE]** Optional: a "Refund" action on the admin's order page through the official refund API,
   for `paid_duplicate` / `paid_late` attempts. Super admin only, with the amount checked against the
   attempt.
10. **[CLAUDE]** Update the docs: `docs/PAYMENTS.md` (Premier PayFast, `premierpayfast.com`, the setup
    fee, T+2 settlement, refund times), and the privacy policy (`app/privacy-policy/client.tsx`) and
    `lib/faq.ts` if the facts change. Add a Terms and Conditions page if PayFast asks for one.

## g. Questions for PayFast support

Send these to `cs@gopayfast.com`, or ask in the onboarding call. Every item marked UNVERIFIED is
something the official site doesn't answer.

**Onboarding**

1. For a **sole proprietorship**: the exact list of KYC documents (CNIC, NTN, a utility bill, a bank
   letter or cancelled cheque, proof of the business address?). Must the business name be on the NTN?
   (UNVERIFIED)
2. The **settlement account**: must it be a business account, in the business's name or in the
   owner's? Which banks? (UNVERIFIED)
3. Do you **review the website**? Which pages must it have (terms and conditions, refund policy,
   delivery policy, the business name and address)? (UNVERIFIED)
4. Your **MDR per method**: local and international cards, bank accounts, Easypaisa, JazzCash,
   Raast. Is it inclusive of tax? Are there minimum or maximum amounts per transaction, or daily
   limits? Is there a chargeback fee? (UNVERIFIED; the setup fee of PKR 20,000 and T+2 settlement are
   on your FAQ.)
5. Are **sandbox and live** credentials separate? When do live credentials follow the sandbox? Is there
   a **merchant portal**, and where are the Merchant ID and Secured Key shown? (UNVERIFIED)

**Hosted checkout** (your developer page documents only the direct API)

6. Please send the **hosted checkout (redirect) integration guide**, with the sandbox and live base
   URLs. We need: the access-token call and its fields; the payment form's action URL and every field
   (required or not, format: `ORDER_DATE`, `TXNDESC`, `CUSTOMER_MOBILE_NO`...); whether `SIGNATURE` is
   required, and how it is built. (UNVERIFIED)
7. **`TXNAMT` format:** whole rupees (`1250`) or two decimals (`1250.00`)? (UNVERIFIED)
8. **`BASKET_ID` rules:** maximum length, allowed characters, and must it be unique per attempt? Ours
   look like `BDH-1234-A1B2C3D4E5`. (UNVERIFIED)
9. Can the hosted page **open on one method** (Card, Easypaisa or JazzCash) through a field, or does it
   always list every method enabled? Are Easypaisa and JazzCash enabled per merchant? (UNVERIFIED)
10. Does the form post **redirect to another host** (a 3-D Secure or wallet page)? We must allow it in
    our Content Security Policy. (UNVERIFIED)

**Notification and returns**

11. The **notification (IPN)** to our `CHECKOUT_URL`: GET or POST, form or JSON, which fields exactly?
    (UNVERIFIED)
12. How do we **verify** it: is it `validation_hash = SHA-256(basket_id|secured_key|merchant_id|err_code)`,
    or something else? Does it use the hash key "issued separately at onboarding"? (UNVERIFIED)
13. From which **IP addresses** do notifications come? Do you **retry** when we don't answer 200: how
    often, and for how long? (UNVERIFIED)
14. Which fields come back on **`SUCCESS_URL` / `FAILURE_URL`**, and are they signed the same way? Is
    there a separate cancel URL? (UNVERIFIED)
15. Do the return and notification URLs have to be **registered** with you, or a domain
    **whitelisted**? Is `https://www.bharawandihatti.com` enough? (UNVERIFIED)

**Status, codes and refunds**

16. The **status API's base URL** for the sandbox and live (`BASE_URL` on your developer page), and
    its port. (UNVERIFIED)
17. `customer_ip` on `/token` is required: for a **server-side status check** after the customer has
    left, which IP should we send? (UNVERIFIED)
18. Is `/transaction/basket_id/<basket_id>` available to **hosted checkout** merchants? What does it
    return when several attempts share an order, or when there is no transaction yet? (UNVERIFIED)
19. Which codes mean **paid** for the hosted checkout: `00` only, or also `79` ("Alternate success")?
    Does `000` ever appear? Is "cancelled by the customer" a code of its own? (UNVERIFIED)
20. Does your API **whitelist our server's IP**? Our host (Vercel) has no fixed outgoing IP. (UNVERIFIED)
21. **Refunds:** can hosted checkout merchants use `/transaction/refund/<transaction_id>`, or the portal
    only? Partial refunds for wallets too? (Your FAQ: refunds take "7–21 working days, depending on the
    issuing bank".)

**Testing**

22. **Test cards and test Easypaisa / JazzCash accounts** for the sandbox, and how to trigger a
    decline, a pending (`001`) and a time-out (`002`). Can the sandbox withhold a notification, so we
    can test recovery by status check? (UNVERIFIED)
