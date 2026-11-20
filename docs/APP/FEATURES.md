# BDH customer app: features

This is every customer feature of the website, by screen, as the iOS and Android app must offer it. The app is customers only, in English only. It talks to the same server (`/api/*` on the website) and the same Supabase database. Shapes and endpoints are in [API_CONTRACT.md](API_CONTRACT.md), rules in [BUSINESS_RULES.md](BUSINESS_RULES.md), screens in [SCREENS_AND_FLOWS.md](SCREENS_AND_FLOWS.md).

**Status:**

- **Exists:** the server has the feature today. The app only builds the screen.
- **Flag:** it is shown only while a server setting turns it on (`GET /api/settings`). Flagged features are marked "later" when the integration is not live yet.
- **NEW:** it needs server work first ([API_CONTRACT.md](API_CONTRACT.md#new-server-work)).

**Permission:**

- **Anyone:** no login.
- **Customer:** a logged-in customer's bearer token.
- **Guest token:** the token a guest order returns.
- A device permission (location, notifications) is named where one is needed.

## Owner decisions (19 November 2026, updated)

- **Customers only, English only, phones only.** Tablets open the app in the phone layout, with no tablet-specific design.
- **Same features as the website.** Guest checkout stays. Orders can't be cancelled, by staff or by customers.
- **Order statuses** stay Pending, Approved, On the way and Delivered. **Delivered is final**: it never changes again. This is not enforced today; it becomes NEW server work.
- **Sign-up works exactly as on the website** and is not changed: the account is created at once (no confirmation email), with 10 sign-ups an hour per IP. Staff accounts come only from the super admin.
- **Phone required, email optional** on every order, on the website and in the app. The phone is validated as the website validates a guest's. Logged-in customers need a NEW change for this.
- **Push:** order updates only, with no quiet hours and no marketing. The events are:
  - placed
  - confirmed
  - shipped
  - delivered
  - delivery charge set

- **"Delete my account" disables the account:** no more login, and push tokens are removed. All data stays, with no retention period. The wording says so honestly. **Store-policy risk:** see [YOU_MUST_DO.md](YOU_MUST_DO.md#remaining-open-questions).
- **Guests** have no account; their data stays, and they can ask the shop by phone or email.
- **No third-party tracking:** no Meta, no ads, no analytics SDKs. Sentry (free plan, scrubbed) is for crashes only, emailed to ahtasham067@gmail.com.
- **Firebase is used only to deliver Android pushes (FCM).** It holds no business data. Supabase is the only database, shared with the website, so stock is kept in one place.
- **Every app version works for at least 90 days** after a newer one is released. Updates are suggested with a soft prompt and forced only for critical security or breaking API changes.

## Feature flags the app reads

| Flag                            | Where                                         | Today                                  | App behaviour when off                                                     |
| ------------------------------- | --------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------- |
| `onlinePayments.enabled`        | `GET /api/settings`                           | Off (PayFast not live, **later**)      | Cash on delivery only. No payment screen.                                  |
| `onlinePayments.methods`        | same                                          | `[]`                                   | Lists which of card / Easypaisa / JazzCash are offered.                    |
| `whatsappConfirmation`          | same                                          | On when the WhatsApp keys are set      | The order confirmation says "Confirm your order on WhatsApp" only when on. |
| `placesEnabled`                 | same                                          | On when the server Maps key is set     | No place search at checkout: the map pin only.                             |
| `urgentEnabled`, `urgentCharge` | same                                          | Admin's choice                         | Normal delivery only.                                                      |
| Courier tracking (Leopards)     | `shipment` inside an order (only once booked) | Mock on the test stack, **later** live | No "Your parcel" block. The order shows its status only.                   |
| Push notifications              | NEW `GET /api/app/config` → `flags.push`      | NEW                                    | No permission prompt, no notification settings.                            |

## Home

| Feature                                                                                                                                                                                                   | Website source                                                      | API                                          | Permission | Status                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------- | ---------- | --------------------------------------------------- |
| Hero banner (deal card from a featured product)                                                                                                                                                           | `components/home/hero.tsx`                                          | `GET /api/products?featured=true&perPage=12` | Anyone     | Exists                                              |
| "Shop by brand" strip: brands with products, most first. The website shows 4 / 6 / 8 / 10 chips by width; the app uses the phone layout everywhere, so 4 chips, then "+N more" (N = brands − 4) to Brands | `components/home/brand-strip.tsx`, `lib/brand-strip.ts`             | `GET /api/brands`                            | Anyone     | Exists                                              |
| "Shop by category" tiles                                                                                                                                                                                  | `components/home/hero.tsx` (`CategoryTiles`)                        | `GET /api/categories`                        | Anyone     | Exists                                              |
| Trust row (the shop's four promises)                                                                                                                                                                      | `components/home/trust-row.tsx`                                     | none (fixed text)                            | Anyone     | Exists                                              |
| Featured products row                                                                                                                                                                                     | `components/home/featured-rail.tsx`                                 | `GET /api/products?featured=true`            | Anyone     | Exists. The admin sets "Featured on the home page". |
| "Shop our products" (newest first, paged)                                                                                                                                                                 | `app/page-client.tsx`                                               | `GET /api/products?page=1&perPage=20`        | Anyone     | Exists                                              |
| WhatsApp band and "Visit us" (outlets, opening hours)                                                                                                                                                     | `components/home/whatsapp-band.tsx`, `components/home/visit-us.tsx` | `GET /api/store-hours`                       | Anyone     | Exists                                              |
| Day-off notice (once per day)                                                                                                                                                                             | `components/ink/closure-notice.tsx`                                 | `GET /api/ordering` (`open`, `message`)      | Anyone     | Exists                                              |
| Search box                                                                                                                                                                                                | `components/ink/header.tsx`                                         | see Search                                   | Anyone     | Exists                                              |

## Catalog: categories, brands, product lists

| Feature                                                                                     | Website source                      | API                                                                                                                   | Permission | Status |
| ------------------------------------------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------- | ------ |
| All categories                                                                              | `app/categories/page.tsx`           | `GET /api/categories`                                                                                                 | Anyone     | Exists |
| A category's products, with its brands as filter chips                                      | `app/categories/[slug]`             | `GET /api/products?category=<name>&brand=&search=&sort=&minPrice=&maxPrice=&page=`, `GET /api/brands?category=<name>` | Anyone     | Exists |
| All brands (logo or initial; "Find a brand" past 12)                                        | `app/brands/page.tsx`               | `GET /api/brands`                                                                                                     | Anyone     | Exists |
| A brand's products, with its categories as filter chips                                     | `app/brands/[slug]`                 | `GET /api/brands/<slug>`, `GET /api/products?brand=<slug>&category=&search=…`                                         | Anyone     | Exists |
| All products list with category and brand chips                                             | `app/products/products-client.tsx`  | `GET /api/products?…`, `GET /api/categories`, `GET /api/brands`                                                       | Anyone     | Exists |
| Sort (newest, price low to high, price high to low, name) and price range                   | `lib/listing-filters.ts`            | `sort=price_asc\|price_desc\|name`, `minPrice`, `maxPrice`                                                            | Anyone     | Exists |
| Active filter chips (Category, Brand, Search) with ✕, and "Clear filters"                   | `components/ink/active-filters.tsx` | none (state only)                                                                                                     | Anyone     | Exists |
| Empty list: "No products found" (or "No {brand} products in {category}") with Clear filters | `app/products/products-client.tsx`  | none                                                                                                                  | Anyone     | Exists |
| Card or list view                                                                           | `lib/product-view.ts`               | none (stored on the device)                                                                                           | Anyone     | Exists |

## Search

| Feature                                                                         | Website source                                      | API                                                        | Permission | Status |
| ------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------- | ---------- | ------ |
| Suggestions while typing: products plus matching brands (with their categories) | `components/search-autocomplete.tsx`                | `GET /api/products/search?q=&limit=8[&category=][&brand=]` | Anyone     | Exists |
| "Search in": all products, one category, or one brand                           | `components/ink/header.tsx`, `lib/listing-query.ts` | same, plus `GET /api/brands`                               | Anyone     | Exists |
| Full results with category and brand filters (AND), chips and Clear filters     | `app/products/products-client.tsx`                  | `GET /api/products?search=&category=&brand=`               | Anyone     | Exists |
| A search also matches brand names                                               | `controllers/products.ts`                           | same                                                       | Anyone     | Exists |

## Product

| Feature                                                                                                                                                                                 | Website source                                                 | API                                                       | Permission | Status                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------- | ---------- | ------------------------------ |
| Product details: pictures, price, discount, savings, description (bullets, numbers, paragraphs), brand link                                                                             | `app/products/[id]`, `lib/description.ts`                      | `GET /api/products/by-slug/<slug>?include_sizes=true`     | Anyone     | Exists                         |
| Product pictures: up to 5, the cover first, then in upload order; swipe with a "2 / 5" counter, tap to open large, tap or pinch to zoom; one picture: no counter; none: the placeholder | `components/ink/product-gallery.tsx`, `lib/product-images.ts`  | same: `image` is the cover, `images` (2 or more) the list | Anyone     | Exists                         |
| The cover only, everywhere else: cards, lists, search suggestions, related products, the options sheet, cart, checkout, order confirmation, My orders, order details, wishlist          | `lib/product-images.ts`                                        | `image` in every product, cart and order answer           | Anyone     | Exists                         |
| Sizes, colors (with the "colors may vary" note), single piece / pack / bulk, stock left                                                                                                 | `components/ink/purchase-picker.tsx`, `lib/client/purchase.ts` | same                                                      | Anyone     | Exists                         |
| Quantity rules: at least 1, bulk from its minimum, never past stock                                                                                                                     | `lib/client/purchase.ts`                                       | `POST /api/cart/quote` checks it again                    | Anyone     | Exists                         |
| Related products (same category, up to 12)                                                                                                                                              | `app/products/[id]`                                            | `GET /api/products/<id>/related`                          | Anyone     | Exists                         |
| Add to cart; quick-add from a card, which opens the options sheet when a choice is needed                                                                                               | `components/ink/options-dialog.tsx`                            | none (cart on the device)                                 | Anyone     | Exists                         |
| Color swatches on cards ("+N" past the row)                                                                                                                                             | `components/ink/color-swatches.tsx`                            | in the product JSON                                       | Anyone     | Exists                         |
| Wishlist heart                                                                                                                                                                          | `components/ink/wishlist-button.tsx`                           | none (on the device)                                      | Anyone     | Exists                         |
| Opening hours and "visit the shop"                                                                                                                                                      | `lib/store-hours.ts`                                           | `GET /api/store-hours`                                    | Anyone     | Exists                         |
| Share product (the web link)                                                                                                                                                            | none                                                           | none                                                      | Anyone     | NEW (app only, no server work) |

## Cart

| Feature                                                                                              | Website source                                   | API                                   | Permission | Status |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------- | ---------- | ------ |
| Cart lines (product, size, color, single / pack / bulk), change quantity, remove                     | `lib/client/cart.ts`, `app/cart`                 | none (saved on the device)            | Anyone     | Exists |
| Live prices, stock and problems per line ("Only 3 are available", "The price of … has changed to …") | `hooks/use-cart-quote.ts`                        | `POST /api/cart/quote`                | Anyone     | Exists |
| Bill: subtotal, delivery (or "To be confirmed"), rounding adjustment (when not 0), total             | `lib/bill.ts`, `components/ink/rounding-row.tsx` | `POST /api/cart/quote`                | Anyone     | Exists |
| Minimum order hint and checkout held until it is met                                                 | `lib/minimum-order.ts`                           | `GET /api/settings`, quote `subtotal` | Anyone     | Exists |
| Free-delivery hint                                                                                   | `hooks/use-store-settings.ts`                    | `GET /api/settings`                   | Anyone     | Exists |
| Checkout held on a day off                                                                           | `components/ink/closure-notice.tsx`              | `GET /api/ordering`                   | Anyone     | Exists |

## Checkout (online only)

| Feature                                                                                                                                                | Website source                                           | API                                                    | Permission                       | Status                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------- |
| As a customer (details filled from the account) or as a guest. Both: name, **phone (required, a valid Pakistani mobile)**, **email optional**, address | `app/checkout`, `lib/guest-checkout.ts`, `lib/phone.ts`  | `POST /api/orders` (`guest: true` for guests)          | Customer or Anyone               | Exists for guests. For customers: NEW (today email is required and the phone isn't format-checked) |
| Saved addresses: pick, or save this one (max 5)                                                                                                        | `components/ink/saved-addresses.tsx`                     | `GET/POST/DELETE /api/addresses`                       | Customer                         | Exists                                                                                             |
| Delivery pin on a map; place search (Pakistan)                                                                                                         | `components/ink/location-picker.tsx`, `place-search.tsx` | `GET /api/places/autocomplete`, `GET /api/places/<id>` | Anyone; device location optional | Exists (`placesEnabled`)                                                                           |
| Delivery charge priced by the server (fixed, or by road distance inside the radius; outside: "to be confirmed")                                        | `lib/server/backend/delivery.ts`                         | `POST /api/cart/quote` with `deliveryLocation`         | Anyone                           | Exists                                                                                             |
| Normal delivery (within 7 days) or urgent delivery with a time slot                                                                                    | `lib/delivery-options.ts`, `lib/delivery-slots.ts`       | `GET /api/ordering`, quote `deliveryOption`            | Anyone                           | Exists (urgent: admin's switch)                                                                    |
| Order instructions (≤ 500 characters)                                                                                                                  | `lib/order-instructions.ts`                              | `POST /api/orders` `instructions`                      | Anyone                           | Exists                                                                                             |
| Payment: cash on delivery                                                                                                                              | `app/checkout`                                           | `paymentMethod: "cod"`                                 | Anyone                           | Exists                                                                                             |
| Payment: card, Easypaisa, JazzCash (PayFast hosted page)                                                                                               | `lib/payments.ts`, `docs/PAYMENTS.md`                    | `POST /api/payments/start` / `return` / `status`       | Customer or Guest token          | Flag `onlinePayments`, **later**                                                                   |
| Place order: re-priced by the server, never twice for one tap                                                                                          | `controllers/orders.ts`                                  | `POST /api/orders` + `Idempotency-Key`                 | Customer or Anyone               | Exists, idempotency NEW                                                                            |
| Disabled offline, with a clear message                                                                                                                 | none                                                     | none                                                   | Anyone                           | NEW (app only)                                                                                     |

## Order confirmation and tracking

| Feature                                                                                                                                   | Website source                     | API                                                                             | Permission               | Status                             |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------- | ------------------------ | ---------------------------------- |
| Confirmation: number, items, bill, delivery, status                                                                                       | `app/order-confirmation/[orderId]` | `GET /api/orders/<id>` or, for a guest, `POST /api/orders/<id>/guest` `{token}` | Customer / Guest token   | Exists                             |
| "Confirm your order on WhatsApp" note                                                                                                     | same                               | `GET /api/settings` `whatsappConfirmation`                                      | Anyone                   | Flag `whatsappConfirmation`        |
| My orders (paged) and an order's status: Pending, Approved, On the way, Delivered (final)                                                 | `app/orders`                       | `GET /api/orders?page=&perPage=`                                                | Customer                 | Exists                             |
| "Your parcel": courier, tracking number, events                                                                                           | `app/orders`, `orderJson.shipment` | inside the order                                                                | Customer / Guest token   | Flag (courier), **later**          |
| Delivery charge to be confirmed by the shop                                                                                               | `orderJson.deliveryChargePending`  | inside the order                                                                | Customer / Guest token   | Exists (the admin sets the charge) |
| Guest orders kept on the device (order id + token), listed under "My orders on this phone"                                                | none (the web keeps only the link) | `POST /api/orders/<id>/guest`                                                   | Guest token              | NEW (app only)                     |
| Push: placed, confirmed, shipped (with tracking number), delivered, delivery charge set. Order updates only: no quiet hours, no marketing | none                               | NEW `POST /api/push/devices` and the server sender                              | Notifications permission | NEW                                |

## Account

| Feature                                                                                                                                                  | Website source                              | API                                                               | Permission         | Status                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------- | ------------------ | -------------------------------------------------------------- |
| Log in by email or phone number plus password                                                                                                            | `app/login`                                 | `POST /api/auth/user-login`                                       | Anyone             | Exists                                                         |
| Register (name, email, phone, address, password ≥ 8): the account is created at once, as on the website (no confirmation email today), 10 an hour per IP | `app/register`                              | `POST /api/auth/user-register`                                    | Anyone             | Exists                                                         |
| Stay logged in (refresh before the 1 h token expires)                                                                                                    | `lib/client/auth-session.ts`                | `POST /api/auth/refresh`                                          | Customer           | Exists                                                         |
| Log out (ends the session on the server)                                                                                                                 | same                                        | `POST /api/auth/logout`                                           | Customer           | Exists                                                         |
| Forgot password (email link) and reset password                                                                                                          | `app/forgot-password`, `app/reset-password` | `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` | Anyone             | Exists. The link must open the app: NEW universal / App Links. |
| Change password                                                                                                                                          | `app/change-password`                       | `POST /api/auth/change-password`                                  | Customer           | Exists                                                         |
| Profile shown (name, email, phone, address)                                                                                                              | login response                              | login response; NEW `GET /api/me` to reload                       | Customer           | NEW endpoint                                                   |
| Saved addresses                                                                                                                                          | `components/ink/saved-addresses.tsx`        | `/api/addresses`                                                  | Customer           | Exists                                                         |
| "Delete my account": **disables** the account (no login, push tokens removed); data kept; honest wording; also a web page                                | none                                        | NEW `DELETE /api/account`, `/account/delete` page                 | Customer           | NEW                                                            |
| Notification settings (on / off)                                                                                                                         | none                                        | NEW `POST` / `DELETE /api/push/devices`                           | Customer or Anyone | NEW                                                            |
| "Update available" (soft, dismissible) and a forced update only for critical security or breaking API changes                                            | none                                        | NEW `GET /api/app/config`                                         | Anyone             | NEW                                                            |

## Wishlist, help and info

| Feature                                                                             | Website source                                                           | API                                                   | Permission | Status |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------- | ---------- | ------ |
| Wishlist (≤ 100, newest first), with live prices; names products no longer sold     | `lib/client/wishlist.ts`, `app/wishlist`                                 | `GET /api/products?ids=1,2,3` (≤ 100)                 | Anyone     | Exists |
| Contact form (name, email, subject, message)                                        | `app/contact`                                                            | `POST /api/contact`                                   | Anyone     | Exists |
| Call or WhatsApp the shop (0326 7888 628), three outlets with "Open in Google Maps" | `lib/store-contact.ts`                                                   | none (fixed in the app, or NEW `GET /api/app/config`) | Anyone     | Exists |
| FAQ, How to order (video), Return policy (14 days), Privacy policy                  | `app/faq`, `app/how-to-order`, `app/return-policy`, `app/privacy-policy` | open the website page in an in-app browser            | Anyone     | Exists |

## Admin, only where customers depend on it

The app has no admin screens and calls no admin API. Customers see the results of these admin actions:

- **Order status:** staff move an order through Pending → Approved → On the way → Delivered (Admin → Orders). Delivered is final (NEW enforcement). Orders can't be cancelled. The app shows the status, and NEW push messages announce it.
- **Delivery charge to be confirmed:** staff set it on the order page, then the bill changes and WhatsApp (when on) sends the confirmation.
- **Courier booking:** staff book the parcel, which gives the tracking number. Leopards is **later**.
- **Catalog:** featured products, brand on / off (a switched-off brand disappears for customers), drafts (never shown), archived products (never shown).
- **Product pictures:** staff add up to 5 pictures on the website's product form, choose the cover and delete pictures. The app only shows them; it never uploads.
- **Settings:** delivery mode and charges, minimum order, urgent delivery, delivery times, days off, opening hours.
