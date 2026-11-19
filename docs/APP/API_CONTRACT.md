# BDH customer app: API contract

The app calls the website's own route handlers (`/api/*`, `app/api/**/route.ts`). These run the same server logic (`lib/server/backend/`) on the same Supabase database. The app never talks to Supabase directly and ships no Supabase key ([DATA_AND_SECURITY.md](DATA_AND_SECURITY.md)).

The machine-readable contract is [openapi.yaml](openapi.yaml) (OpenAPI 3.1). It covers 40 operations: 35 that exist and 5 marked `x-status: proposed`. The `bdh-app` repo generates its types from it ([STACK_AND_PLAN.md](STACK_AND_PLAN.md)).

## Server actions

**There are none.** `grep "use server"` finds 0. The website's pages call `/api/*` with `fetch`. The server-rendered pages also load data through `lib/server/storefront.ts`, and every one of those loaders has a REST endpoint the app can use:

| Server loader (`lib/server/storefront.ts`)      | Used by                  | REST endpoint for the app                                              |
| ----------------------------------------------- | ------------------------ | ---------------------------------------------------------------------- |
| `liveCategories`                                | home, categories, header | `GET /api/categories`                                                  |
| `firstProductPage(category, brand, sort, …)`    | lists                    | `GET /api/products?category=&brand=&sort=&minPrice=&maxPrice=&search=` |
| `allBrands`                                     | home, brands             | `GET /api/brands`                                                      |
| `brandsInCategory`                              | category page            | `GET /api/brands?category=<name>`                                      |
| `brandBySlug`                                   | brand page               | `GET /api/brands/<slug>`                                               |
| `relatedProducts`                               | product page             | `GET /api/products/<id>/related`                                       |
| `featuredProducts`                              | home                     | `GET /api/products?featured=true`                                      |
| `storeSettings`, `orderCutoffMinutes`           | FAQ, contact             | `GET /api/settings`, `GET /api/ordering`                               |
| product page (`backendFetch /products/by-slug`) | product page             | `GET /api/products/by-slug/<slug>?include_sizes=true`                  |

So nothing has to be exposed for parity. The NEW endpoints below exist only for app needs: push, account deletion, safe retries and version checks.

## Rules for every call

- **Base URL:** the site's address (`NEXT_PUBLIC_SITE_URL`, set per build profile). The test stack is `http://127.0.0.1:3100`.
- **Headers:**
  - Send `Accept: application/json` exactly. With a list that holds `*/*` (fetch's default), a 404 or 500 from the backend comes back as an empty HTML body (`lib/server/backend/http.ts`, `acceptsJson`).
  - Send `Content-Type: application/json` on bodies.
- **Auth:** `Authorization: Bearer <token>` for a logged-in customer.
  - Guest orders prove themselves with `guestToken` in the request **body**, never in a URL.
  - **Refresh:** refresh 60 s before `expiresAt` with `POST /api/auth/refresh`, the way `lib/client/auth-session.ts` does. On a 401, refresh once and retry once; after that, send the customer to log in.
  - Refresh tokens rotate, with a 10 s reuse window, so only one refresh may run at a time.
- **Errors** keep the Rails shapes. The app reads, in this order:
  - `errors[]`: show them all
  - `message`
  - `error`
  - the HTTP status

  | Shape                                             | When                                                                                                               |
  | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
  | `{ "error": "Unauthorized" }` 401                 | no or bad token (backend)                                                                                          |
  | `{ "message": "…" }`                              | route-handler errors and most 4xx (login, reset, contact, places)                                                  |
  | `{ "errors": ["…"] }` 422                         | Rails validations (register, order validation)                                                                     |
  | `{ "message", "errors": [] }` 422                 | order refusals, addresses                                                                                          |
  | `{ "message", "errors", "code" }` 422             | order refused by the schedule: `code` `store_closed` or `slot_unavailable`                                         |
  | `{ "message", "code" }` 409 / 502                 | payments: `payments_off`, `already_paid`, `not_payable`, `method_off`, `too_many_attempts`, `provider_unavailable` |
  | `{ "message", "error": "Too Many Requests" }` 429 | rate limited; header `Retry-After` (seconds)                                                                       |
  | `{ "status": 404, "error": "Not Found" }`         | an unknown record (with the JSON Accept header)                                                                    |

- **Money.** All calculation stays on the server. Product prices are decimal **strings** (`"150.0"`). Quote and order totals are numbers.
  - The app never adds up a bill: it shows the numbers from `POST /api/cart/quote` before the order and from the order afterwards.
  - Money is formatted as `lib/currency.ts` does: ₨, thousands separators, and paisa shown only when there are some.
- **Paging:** `page` from 1. Send `perPage=20` for products and `perPage=10` for orders. The server has no maximum today ([DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#risks-a-mobile-client-exposes)).
- **Compatibility:**
  - Responses only ever gain optional fields. Many appear only when they apply (`brand`, `colors`, `sellPack`, `roundingAdjustment`, `paymentStatus`, `shipment`…), so decode them leniently.
  - Ignore unknown fields.
  - Treat a missing optional field as "not applicable".

## Endpoints the app uses

Full shapes are in [openapi.yaml](openapi.yaml). "Limit" is the rate limit in `lib/server/rate-limit.ts`.

| Group                | Method and path                                                                                     | Auth                     | Notes                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog              | `GET /api/products`                                                                                 | none                     | Filters AND together: `category` (name), `brand` (slug), `search`, `sort`, `minPrice`, `maxPrice`, `featured`, `ids` (≤ 100), `include_sizes` |
| Catalog              | `GET /api/products/search?q=&limit=&category=&brand=`                                               | none                     | Suggestions; `limit` 1–20 (8 by default)                                                                                                      |
| Catalog              | `GET /api/products/by-slug/{slug}?include_sizes=true`                                               | none                     | The product screen                                                                                                                            |
| Catalog              | `GET /api/products/{id}`                                                                            | none                     | By id (deep links with an id)                                                                                                                 |
| Catalog              | `GET /api/products/{id}/related`                                                                    | none                     | `{ success, data: Product[] }`, up to 12                                                                                                      |
| Catalog              | `GET /api/categories`, `GET /api/categories/{id}`                                                   | none                     | Live categories only                                                                                                                          |
| Catalog              | `GET /api/brands[?category=][&search=]`, `GET /api/brands/{slug}`                                   | none                     | Customers get active brands only; show those with `productCount > 0`                                                                          |
| Store                | `GET /api/settings`                                                                                 | none                     | Delivery settings, hours and **flags**: `onlinePayments`, `whatsappConfirmation`, `placesEnabled`, `urgentEnabled`                            |
| Store                | `GET /api/ordering`                                                                                 | none                     | Open today, closure message, urgent slots (shop clock)                                                                                        |
| Store                | `GET /api/store-hours`, `GET /api/health`                                                           | none                     |                                                                                                                                               |
| Cart                 | `POST /api/cart/quote`                                                                              | none                     | Limit with a pin: 120 / h / IP                                                                                                                |
| Orders               | `POST /api/orders`                                                                                  | bearer, or `guest: true` | Limits: 30 / h / IP, 20 / h / session; guests 10 / h / IP and 5 placed / day / phone                                                          |
| Orders               | `GET /api/orders`, `GET /api/orders/{id}`                                                           | bearer                   | The customer's own only                                                                                                                       |
| Orders               | `POST /api/orders/{id}/guest` `{ token }`                                                           | guest token              | Any other order or token: the same 404                                                                                                        |
| Auth                 | `POST /api/auth/user-login`                                                                         | none                     | Limits: 30 / 15 min / IP; 10 failures / 15 min / account                                                                                      |
| Auth                 | `POST /api/auth/user-register`                                                                      | none                     | Limit 10 / h / IP; answers 201 and logs in                                                                                                    |
| Auth                 | `POST /api/auth/refresh`, `POST /api/auth/logout`                                                   | refresh token / bearer   |                                                                                                                                               |
| Auth                 | `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `POST /api/auth/change-password` | none / none / bearer     | Limits: reset email 5 / h / IP and 3 / h / email; password 10 / h / IP                                                                        |
| Account              | `GET`, `POST /api/addresses`, `DELETE /api/addresses/{id}`                                          | bearer                   | Max 5; limit 60 / h / IP                                                                                                                      |
| Checkout             | `GET /api/places/autocomplete?q=&session=`, `GET /api/places/{id}?session=`                         | none                     | Google Places through the server key; limit 300 / h / IP                                                                                      |
| Account              | `POST /api/contact`                                                                                 | none                     | Limit 5 / h / IP                                                                                                                              |
| Payments (**later**) | `POST /api/payments/start` / `return` / `status` / `cancel`                                         | bearer or `guestToken`   | Only while `onlinePayments.enabled`; 120 / h / IP                                                                                             |

## Not for the app

These handlers exist but the customer app must never call them:

- every `/api/admin/**` route
- the catalog writes (`POST`/`PUT`/`DELETE` on products, sizes, categories and brands)
- `PUT /api/orders/{id}`, `PUT /api/settings`, `PUT /api/store-hours`, `GET /api/revenues`
- `/api/cron/*` (Vercel Cron with `CRON_SECRET`)
- `/api/whatsapp/webhook` (Meta)
- `/api/payments/payfast/notify` (PayFast)

[openapi.yaml](openapi.yaml) leaves them out, so the generated client has no function for them. A CI check in `bdh-app` should fail if any `/api/admin` path appears in its code.

## NEW server work

None of this exists yet. Each item needs its own change in this repo, with tests and the usual migration rules: expand, then contract, with RLS on and no grants to `anon` or `authenticated`. The app's milestones depend on it ([STACK_AND_PLAN.md](STACK_AND_PLAN.md)).

### 1. Idempotent order placement

- **Header:** `Idempotency-Key: <uuid v4>` on `POST /api/orders` and `POST /api/payments/start`.
- **Table:** `order_requests` (`key uuid`, `actor text` = `user:<id>` or `guest:<sha256(phone)>`, `request_hash text`, `status` (`processing` | `done`), `response jsonb`, `order_id bigint`, `created_at`), `unique (actor, key)`.
- **How it works:**
  - The route handler claims the key **before** the rate-limit hit and the backend call.
  - **Same key, same body hash, done:** replay the stored answer (same `orderId`; a guest's `guestToken` is stored encrypted or replayed from the device's own copy), with no new order and no WhatsApp send.
  - **Still processing:** 409 `idempotency_in_progress`.
  - **Different body:** 422 `idempotency_mismatch`.
- Rows expire after 24 h (daily cron).
- A request without the header behaves exactly as today, so the website and the parity golden master are unchanged.

### 2. Push notifications

- **Tables:**
  - `push_devices` (`id`, `expo_token text unique`, `platform`, `user_id` nullable → `users`, `app_version`, `enabled`, `last_seen_at`, timestamps).
  - `push_order_subscriptions` (`device_id`, `order_id`, primary key on both) for guest orders. A guest order is linked only with its guest token.
  - Delivery is recorded on `push_messages` (`order_id`, `device_id`, `event`, `ticket_id`, `status`, `error`, `created_at`), so the same event is never sent twice.
- **Endpoints:**
  - `POST /api/push/devices` (register or refresh, link to the customer and guest orders)
  - `DELETE /api/push/devices/{token}` (unsubscribe: logout, or the app's switch turned off)
- **Sender:** `lib/server/push.ts` sends to the **Expo Push Service** (`expo-server-sdk`, which wraps FCM v1 and APNs) in `after()`.
  - It reads receipts and deletes tokens that answer `DeviceNotRegistered`.
  - The access token (`EXPO_ACCESS_TOKEN`) is server-only.
  - Turned off unless set, like WhatsApp.
- **Events and where they fire:**

  | Event                                    | Message                                                                            | Hook point (today's code)                                                                                                                                               |
  | ---------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Order placed                             | "Order #123 placed. Total ₨1,250 (cash on delivery)."                              | `app/api/orders/route.ts` after 201 (COD); for online orders once paid (`controllers/payments.ts`, `mark_payment_paid`)                                                 |
  | Order confirmed (`approved`)             | "Order #123 is confirmed."                                                         | `controllers/orders.ts` `update`, `lib/server/whatsapp.ts` (Confirm tap), `controllers/payments.ts` (paid)                                                              |
  | Shipped (`on-the-way` or courier booked) | "Order #123 is on the way. Tracking number LE123456789." (number only when booked) | `controllers/orders.ts` `update`; `controllers/courier.ts` `book` (**later**)                                                                                           |
  | Delivered                                | "Order #123 was delivered. Thank you!"                                             | `controllers/orders.ts` `update`; courier sync when it reports delivery (**later**)                                                                                     |
  | Cancelled                                | "Order #123 was cancelled."                                                        | `release_unpaid_order` callers (`payments.ts` cancel, expiry). Staff have no "Cancelled" status for COD orders today ([YOU_MUST_DO.md](YOU_MUST_DO.md#open-questions)). |
  | Delivery charge set (pending orders)     | "Delivery for order #123 is ₨150. Total ₨1,400."                                   | `app/api/admin/orders/[id]/delivery-charge` route                                                                                                                       |

  Each notification carries `data: { orderId, url: "/orders/<id>" }` (guests: `/order-confirmation/<id>`), with no personal data in the text beyond the order number and amounts.

### 3. `GET /api/me`

- Returns `{ user: { id, email, name, phone_number, address } }`, the login's customer JSON.
- The app uses it to restore a session at launch and to notice a deleted account.

### 4. `DELETE /api/account`

- Body `{ password }`. Required by App Store guideline 5.1.1(v) and Google Play's account deletion policy.
- **What it does:**
  - checks the password
  - deletes `user_addresses` and `push_devices`
  - anonymises `users` (name, email, phone, address)
  - deletes the Supabase Auth user, which ends every session
  - keeps orders for the shop's records (the owner confirms what is kept and for how long)
- **Web page:** the same action needs a web page (for example `/account/delete`) for Google Play's "data deletion URL".

### 5. `GET /api/app/config?platform=&version=`

- **Returns:**
  - `minimumVersion` and `latestVersion`, from env or `store_settings`
  - `storeUrl`
  - `flags`: `push`, `onlinePayments`, `courierTracking`
  - contact numbers
  - the help page URLs
- An app below `minimumVersion` shows "Please update" and blocks ordering. Browsing still works.

### 6. Links that open the app

- **iOS:** `public/.well-known/apple-app-site-association` (universal links) for the paths in [SCREENS_AND_FLOWS.md](SCREENS_AND_FLOWS.md#deep-links).
- **Android:** add the native app's signing fingerprints to `public/.well-known/assetlinks.json`, which today lists the TWA's.
- The reset email already links to `<site>/reset-password?token=…`. It needs no change once the links open the app.

### 7. Later: PayFast and Leopards in the app

- **PayFast:**
  - `POST /api/payments/start` returns a form (`action`, `fields`). The app posts it inside a WebView.
  - It watches for the website's `/payment/success|failed|cancelled` return addresses, then sends their query fields to `POST /api/payments/return` and closes the WebView.
  - Nothing is trusted from the WebView itself: the server verifies with PayFast as it does for the website (`docs/PAYMENTS.md`).
- **Leopards:** the app only reads `shipment` in the order JSON. There is no app work beyond the "Your parcel" block.
