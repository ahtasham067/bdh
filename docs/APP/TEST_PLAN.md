# BDH customer app: test plan

## Tools

- **Maestro** for the app's acceptance flows: YAML flows that drive the real iOS and Android builds. It runs in EAS Workflows and locally on simulators and emulators. It is preferred over Detox, which needs native test code in the app and is slower to keep up with Expo upgrades.
- **Jest + React Native Testing Library** for components and pure logic in `bdh-app` (cart, cache rules, money formatting, link parsing).
- **Contract tests:** generated types from [openapi.yaml](openapi.yaml), plus a response-schema check (`openapi-response-validator` or Zod schemas generated from the spec) against the test stack, run in this repo's CI so a server change can't break the app unnoticed.
- **This repo keeps its own tests:** Jest, pgTAP, API parity and Playwright. Every NEW server endpoint gets Jest, pgTAP and Playwright `request` tests here.

## Test stack and seed data

The app runs against the same local stack the Playwright suite uses (`TESTING.md`):

```bash
supabase start
PARITY_NEXT_PORT=3100 npm run parity:serve   # app on :3100, control server on :4012
# Android emulator reaches it at http://10.0.2.2:3100, the iOS simulator at http://127.0.0.1:3100
```

- **Reset:** `POST http://127.0.0.1:4012/reset` before each flow group. It restores `supabase/seed.sql` and the seeded logins.
- **Brands:** `POST http://127.0.0.1:4012/brands {"count": N}` sets up N brands with products (0, 1, 3, 8, 12, 100).
- **Mocks on the stack:**
  - Google Places and Routes (`GOOGLE_PLACES_API_BASE`, `GOOGLE_ROUTES_API_BASE`)
  - WhatsApp Graph API (`WHATSAPP_API_BASE`, control `GET /whatsapp`, `POST /whatsapp/fail`)
  - PayFast (mock, sandbox mode)
  - courier (`COURIER_PROVIDER=mock`)
  - fixed shop clock (`STORE_CLOCK_TIME=08:00`)
  - NEW: an Expo Push mock (`EXPO_PUSH_API_BASE`) that records what would be sent
- **Seed data:**
  - 6 categories (Stationery, Art Supplies, General Store, and 3 legacy rows)
  - 15 products
  - 16 orders
  - settings as in `seed.sql`

### Test accounts

These are local and test only; the passwords live in `scripts/dev/accounts.ts`.

| Who                                  | Login                                    | Password        | Use                                                                                    |
| ------------------------------------ | ---------------------------------------- | --------------- | -------------------------------------------------------------------------------------- |
| Customer with orders                 | `ali@example.com` or phone `03001234567` | `password123`   | Login, my orders, saved addresses, checkout                                            |
| Second customer                      | `sara@example.com` (`03007654321`)       | `password456`   | Order isolation (can't see Ali's orders)                                               |
| Mixed-case email                     | `Mixed.Case@Example.com` (`03211112222`) | `password789`   | Login is exact-case                                                                    |
| Guest                                | none                                     | none            | Guest checkout, guest token, guest push                                                |
| Admin (set-up only, through the API) | `superadmin`                             | `superadmin123` | Change an order's status, set a delivery charge, book a courier: the triggers for push |

Each flow that registers makes a unique email (`app+<timestamp>@example.com`). Nothing is ever run against production.

## Playwright specs → app acceptance flows

**Port** means a Maestro flow with the same steps and checks. **API** means the server behaviour is already covered by Playwright `request` tests here, so the app flow checks only what the app shows. **n/a** means admin or web-only.

| Playwright spec (tests)                                                                                                          | App flow                                                                                                                                                                                      | Port                       |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `smoke` (4)                                                                                                                      | `smoke.yaml`: home, category, brand and product open; add to cart; COD checkout. The PayFast case comes later.                                                                                | Port                       |
| `storefront` (16)                                                                                                                | `browse.yaml`, `search.yaml`: products with prices, options sheet, category filter, suggestions, list search                                                                                  | Port                       |
| `home-hero` (6)                                                                                                                  | `home.yaml`: hero / deal card, sections order                                                                                                                                                 | Port                       |
| `home-brands` (3)                                                                                                                | `brand-strip.yaml`: 0/1/3/8/12/100 brands on a phone and a tablet (phone layout on both); chips shown = 4, "+N more" (N = brands − 4) and its label, nothing at 0, → Brands; 44 pt targets    | Port                       |
| `brands` (12)                                                                                                                    | `brands.yaml`: directory, "Find a brand" past 12, brand page and its category chips, brand chips on a category                                                                                | Port                       |
| `scoped-search` (8)                                                                                                              | `scoped-search.yaml`: category + brand + search AND, chips with ✕, Clear filters resets all, empty state with Clear filters, "Search in" brand → brand screen, Filters button on every device | Port                       |
| `product-cards` (6), `product-views` (4), `card-colors` (7)                                                                      | `cards.yaml`: card/list toggle remembered, swatches, "+N" colors, quick-add                                                                                                                   | Port                       |
| `product-description` (1)                                                                                                        | `product.yaml`: bullets, numbers, paragraphs                                                                                                                                                  | Port                       |
| `variant-choice` (7), `color-disclaimer` (4)                                                                                     | `options.yaml`: preselect only a single choice; "Choose size/color"; disclaimer                                                                                                               | Port                       |
| `variants-stock` (7), `size-pricing` (5), `bulk` (3), `bulk-products` (2, customer part)                                         | `options-stock.yaml`: sizes' prices, pack = N pieces, second pack refused, bulk minimum                                                                                                       | Port                       |
| `catalog-options` (9, customer part)                                                                                             | `cart-count.yaml`: cart badge follows quantity across screens and restarts                                                                                                                    | Port                       |
| `discount-percent` (3), `bill-rounding` (5)                                                                                      | `bill.yaml`: discounted prices to the paisa, "Rounding adjustment" only when not ₨0, total whole rupees                                                                                       | Port                       |
| `minimum-order` (6)                                                                                                              | `minimum-order.yaml`: hint, checkout held, server refusal text                                                                                                                                | Port                       |
| `delivery-charges` (14), `delivery-radius` (9)                                                                                   | `delivery.yaml`: fixed charge, free threshold, distance pricing, outside the radius → "to be confirmed", COD only, map unavailable → `noDeliveryPin`                                          | Port                       |
| `delivery-times` (5), `days-off` (8), `store-hours` (3)                                                                          | `schedule.yaml`: normal vs urgent, slots, `slot_unavailable` reload, day-off notice and refusal, hours                                                                                        | Port                       |
| `order-instructions` (7)                                                                                                         | `instructions.yaml`: 500-character limit and counter, shown on the order                                                                                                                      | Port                       |
| `guest-checkout` (7)                                                                                                             | `guest-checkout.yaml`: validation messages, order, confirmation via the guest token, "On this phone" list                                                                                     | Port                       |
| `account` (5), `session` (3)                                                                                                     | `account.yaml`: register, duplicate, phone login, wrong password, change password, forgot / reset by deep link, refresh before expiry, rejected session → login                               | Port                       |
| `wishlist` (9)                                                                                                                   | `wishlist.yaml`: save, 100 limit, live prices, "No longer available"                                                                                                                          | Port                       |
| `errors` (4)                                                                                                                     | `errors.yaml`: session ended at Place order → log in → back; failed load → Try again; contact offline message                                                                                 | Port                       |
| `whatsapp` (11)                                                                                                                  | `whatsapp-note.yaml`: the confirmation note shows only when the flag is on; status turns Approved after a mocked Confirm                                                                      | API + Port (customer view) |
| `courier` (6)                                                                                                                    | `parcel.yaml`: "Your parcel" with the tracking number once booked (**later**)                                                                                                                 | API + Port (later)         |
| `payments` (12)                                                                                                                  | `payfast.yaml`: methods offered, WebView pay, decline and retry, cancel returns the stock (**later**)                                                                                         | API + Port (later)         |
| `soft-delete` (4), `catalog-rules` (3)                                                                                           | `visibility.yaml`: a deleted product leaves lists and is refused in the cart                                                                                                                  | Port (customer part)       |
| `audit-fixes` (10)                                                                                                               | header search goes to results; share copies the link                                                                                                                                          | Port (2 tests)             |
| `responsive` (8)                                                                                                                 | `layout.yaml`: phone sizes; tablets open in the phone layout (iPad compatibility window; Android content ≤ 600 dp, centred, in portrait and landscape); no clipped text                       | Port                       |
| `light-only` (5)                                                                                                                 | `appearance.yaml`: light with the device in dark mode; contrast audited manually (Accessibility Inspector / Accessibility Scanner)                                                            | Port                       |
| `console` (5)                                                                                                                    | Replaced by "no errors in Sentry or the device log during the run"                                                                                                                            | Replaced                   |
| `security-seo` (15), `pwa` (7), `order-tutorial` (13)                                                                            | Web only (headers, SEO, service worker, popup). The How to order page opens in the in-app browser.                                                                                            | n/a                        |
| `admin*` (25), `staff` (7), `import-export` (9), `category-import-export` (3), `manual-order-extras` (3), `deleted-products` (4) | Admin                                                                                                                                                                                         | n/a                        |

## Missing tests (new for the app)

| Area                                                | Flow                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Offline browsing                                    | Browse home, a category and two products online → airplane mode → relaunch: the banner reads "You are offline, showing saved items"; the viewed products open; an unviewed list says it isn't saved; add to cart works                                                                                                                                |
| Offline checkout                                    | Offline: Checkout disabled with its message; Place order disabled when the connection drops on the checkout screen; back online: the cart re-quotes                                                                                                                                                                                                   |
| Cache limits                                        | Seed 100 brands and open 250 products: the persisted cache stays ≤ 5 MB and the oldest products are evicted; after 30 days (clock moved) the cache is wiped                                                                                                                                                                                           |
| Idempotent retry                                    | Mock a timeout after the server accepted the order: the retry with the same key returns the same `orderId`; 1 order in the DB; 1 WhatsApp message; stock taken once                                                                                                                                                                                   |
| Price change                                        | Change a price through the admin API between quote and order: the order is refused with "The price of … has changed", the cart re-quotes                                                                                                                                                                                                              |
| Push: permission                                    | No prompt on first launch; the explainer after the first order; **Not now** gives no system prompt; **Turn on** gives the system prompt; denied → Account shows **Open settings**                                                                                                                                                                     |
| Push: events                                        | With the Expo Push mock: placed, approved, on hold (WhatsApp Cancel on a pending order only; none for an approved order or a second tap), on the way (with the tracking number when booked), delivered, delivery charge set → exactly one message each, with the order number and `data.url`. Never a "cancelled" or marketing push; sent at any hour |
| Push: tap                                           | Tap a notification (cold and warm start) → that order's screen; a guest's → its confirmation                                                                                                                                                                                                                                                          |
| Push: unsubscribe                                   | Logout, app switch off and account deletion → the token removed; the next event sends nothing; a `DeviceNotRegistered` receipt deletes the token                                                                                                                                                                                                      |
| Push: guest                                         | A guest order on a device with permission → linked through the guest token; another device can't subscribe without the token                                                                                                                                                                                                                          |
| Token refresh                                       | Access token expiring in 30 s → refreshed once even with 5 parallel requests; a refresh reused after rotation → logged out cleanly                                                                                                                                                                                                                    |
| Deep links                                          | `/products/<slug>`, `/categories/<slug>?brand=`, `/brands/<slug>`, `/reset-password?token=`, `/order-confirmation/<id>#t=` open the right screen, from cold start too                                                                                                                                                                                 |
| Account deletion (disable)                          | Wrong password refused. Right password → logged out; login answers "This account has been deleted."; the old token is refused at once; push tokens gone. Through the admin API: profile, saved addresses and orders still there, unchanged. The web page `/account/delete` does the same. The wording says the account is closed and orders are kept  |
| Version gate                                        | `/api/app/config`: `latestVersion` above the build → a dismissible "Update available", once per version, everything works; `minimumVersion` above the build → "Please update the app to place an order.", checkout blocked, browsing allowed                                                                                                          |
| Delivered is final (server, this repo)              | A delivered order: `PATCH` status, total, payment method or slot → 422 and nothing changed; a direct SQL update → the trigger raises; the admin page's select is disabled; WhatsApp and courier sync fields still update. Non-delivered orders move as today. Parity: only `update.otherFields` differs, and it is recorded                           |
| Phone required, email optional (server and website) | A logged-in order without an email → placed, address stored; a missing or invalid phone → 422 with the website's message; `+92 300 1234567` → stored as `03001234567`; guest flows unchanged                                                                                                                                                          |
| `perPage` cap (server, this repo)                   | Anonymous and customer `perPage=1000` → 100; admin token unchanged; sitemap, wishlist (100), the admin dashboard, orders page and manual order picker unchanged; parity diff recorded for `products.index.perPage1000` only                                                                                                                           |
| API versioning                                      | Requests carry `X-App-Platform` and `X-App-Version`; an app version 90 days past its successor still passes the smoke flow against the current server                                                                                                                                                                                                 |
| Rate limits                                         | Repeated wrong logins → the 429 message is shown and the app doesn't retry                                                                                                                                                                                                                                                                            |
| Accessibility                                       | Every interactive element has a label; the 44 pt / 48 dp minimum on every screen (Maestro assertions plus a manual VoiceOver and TalkBack pass per release)                                                                                                                                                                                           |
| Large text                                          | Font scale 200%: home, product, cart and checkout readable, no clipped prices                                                                                                                                                                                                                                                                         |
| No Google Play services                             | A Huawei-style device or an emulator without GMS: no crash; place search plus "to be confirmed" path; no push                                                                                                                                                                                                                                         |
| Crash reporting                                     | A forced test crash (app) and a forced server error (website, server only) reach Sentry with symbols and **without** tokens, names, emails, phone numbers or addresses; each new issue emails the owner                                                                                                                                               |
| No third-party tracking                             | During a full run the app talks only to the site's API, Cloudinary, Google Maps, Expo push and Sentry: no Meta, ads or analytics hosts; no tracking prompt on iOS                                                                                                                                                                                     |

## Device matrix

Every release runs the **full suite** on the emulators and simulators marked **F**, and the **smoke + offline + push** subset on the physical devices marked **S**.

| Platform | Version                              | Device                                                                         | Suite |
| -------- | ------------------------------------ | ------------------------------------------------------------------------------ | ----- |
| Android  | 7.0 (API 24, minimum)                | Emulator, 2 GB RAM, Pixel profile                                              | F     |
| Android  | 7.x / 8.x                            | Low-end physical phone (2 GB)                                                  | S     |
| Android  | 10 (API 29)                          | Emulator                                                                       | F     |
| Android  | 13 (API 33, notification permission) | Physical mid-range (Samsung A series)                                          | S     |
| Android  | 14 (API 34)                          | Emulator                                                                       | F     |
| Android  | 15 (API 35, edge-to-edge)            | Emulator                                                                       | F     |
| Android  | 16 (API 36, target)                  | Physical (Pixel)                                                               | S     |
| Android  | 17 (API 37, latest)                  | Emulator                                                                       | F     |
| Android  | 13+ tablet                           | Emulator, 10" tablet: phone layout, portrait and landscape                     | F     |
| Android  | No Google Play services              | Emulator image without GMS                                                     | S     |
| iOS      | 16.4 (minimum)                       | Simulator iPhone 8                                                             | F     |
| iOS      | 16.x                                 | Physical iPhone 8 or X                                                         | S     |
| iOS      | 17                                   | Simulator iPhone 11                                                            | F     |
| iOS      | 18                                   | Simulator iPhone 13; iPad (10th gen): opens in the iPhone compatibility window | F     |
| iOS      | 26                                   | Physical iPhone 15                                                             | S     |
| iOS      | 27 (latest)                          | Simulator, current iPhone                                                      | F     |

Push notifications and universal links are checked on **physical** devices: simulators don't receive real APNs or FCM pushes.

## Release gate

- All **F** flows pass on the matrix. The **S** subset passes on the physical devices.
- Contract tests pass against the test stack, and this repo's CI passes, including parity: 176 match, 125 expected, 0 diff, 16 skipped.
- Crash-free sessions ≥ 99.5% in the internal test track (TestFlight / Play internal testing) for 3 days.
- Manual VoiceOver and TalkBack pass. Manual check that nothing personal appears in Sentry.
