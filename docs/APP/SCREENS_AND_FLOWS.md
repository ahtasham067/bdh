# BDH customer app: screens and flows

The website's customer pages, as app screens. Colours, logo and shapes are the website's pastel storefront skin (`app/theme-pastel.css`, `lib/logo-mark.ts`). Light mode only, as on the website.

## Sitemap

```
Tabs
├── Home                      /
│   ├── Brands (all)          /brands
│   └── Brand                 /brands/<slug>[?category=&search=]
├── Categories                /categories
│   └── Category              /categories/<slug>[?brand=&search=]
├── Search                    /products[?search=&brand=]   (also opened by "+N more", chips, suggestions)
├── Cart                      /cart
│   └── Checkout              /checkout
│       ├── Location picker   (sheet: map + place search)
│       ├── Payment           (later: PayFast, behind onlinePayments)
│       └── Order confirmation /order-confirmation/<id>
└── Account                   /orders, /login, …
    ├── Log in / Register / Forgot password / Reset password (deep link)
    ├── My orders → Order details
    ├── Saved addresses
    ├── Change password
    ├── Notifications (NEW)
    ├── Delete account (NEW)
    ├── Wishlist              /wishlist
    ├── Contact us            /contact
    └── Help: FAQ, How to order, Return policy, Privacy policy (in-app browser)
Shared
├── Product                   /products/<slug>   (from any card, suggestion or deep link)
└── Options sheet             (size, color, single / pack / bulk, quantity)
```

There are 5 tabs: Home, Categories, Search, Cart (with a count badge) and Account. A Wishlist heart with a count sits in the Home header, as the website header shows it from 640 px.

**Phones only (decided).** On a tablet the app opens in the phone layout, with no tablet-specific design:

- **iOS:** `supportsTablet: false`. iPadOS runs the iPhone app in its compatibility window.
- **Android tablets:** the phone layout, centred, with its content at most 600 dp wide. It must also work in landscape and in resizable windows: Android 16 and later ignore an app's portrait lock on large screens for apps targeting API 36.

**App-wide states:**

- **"Update available"** (soft, dismissible, once per version) when `GET /api/app/config` reports a newer `latestVersion`.
- **"Please update the app to place an order."** with a store link, only below `minimumVersion`. Browsing still works.

## Deep links

The paths match the website, so a shared link or an email opens the same screen. These need NEW universal links (iOS) and App Links (Android); see [YOU_MUST_DO.md](YOU_MUST_DO.md).

| Website path                                | Screen                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `/`                                         | Home                                                                      |
| `/products?search=&brand=`                  | Search results, filters applied                                           |
| `/categories/<slug>?brand=&search=`         | Category                                                                  |
| `/brands/<slug>?category=&search=`          | Brand                                                                     |
| `/products/<slug>`                          | Product                                                                   |
| `/order-confirmation/<id>#t=<token>`        | Order confirmation. The guest token is saved on the device, never logged. |
| `/reset-password?token=<token>`             | Reset password                                                            |
| `/cart`, `/wishlist`, `/orders`, `/contact` | Those screens                                                             |
| Any other path                              | Opens in the in-app browser                                               |

## Screens

**Product pictures:** every screen that shows a product shows its **cover** only (`image`): Home (featured, newest), Category, Brand and Search results (cards and list rows), search suggestions, related products, the options sheet, Cart, Checkout's summary, Order confirmation, My orders, Order details and Wishlist. Only the Product screen shows all of a product's pictures ([Product](#product)). Without a picture, each shows the placeholder.

Each screen lists its data, its actions and its states. "Offline" means no internet: cached data with the banner "You are offline, showing saved items" ([NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#offline-and-cache)).

### Home

- **Data:**
  - featured products
  - brands
  - categories
  - newest products, page 1
  - ordering status (for the day-off notice)
- **Order, top to bottom:**
  - search box
  - hero / deal card
  - **Shop by brand** strip
  - **Shop by category** tiles
  - trust row
  - featured row
  - **Shop our products** grid (more on scroll)
  - WhatsApp band and **Visit us** (outlets and opening hours)
- **Brand strip:**
  - brands with products only, most products first
  - each chip shows the logo (28 pt) or the name, and opens the brand
  - chips shown: **4**. The website shows 4 / 6 / 8 / 10 by width (`lib/brand-strip.ts`, `BRAND_STRIP_TIERS`); the app always uses the phone tier, tablets included.
  - after them one **"+N more"** chip, where N = brands − 4, with the accessible name "View all N more brands" ("View 1 more brand" for one); it opens Brands
  - no brands with products: no heading, no box and no gap
- **States:**
  - **Loading:** skeleton tiles of fixed size, so nothing moves when the data arrives.
  - **Error:** "Couldn't load. Pull to refresh."
  - **Offline:** cached sections, plus the banner.
  - **Day off:** the closure notice once per day, with the admin's message.

### Brands

- **Data:** `GET /api/brands`. It lists brands with `productCount > 0`.
- **Content:** tiles with the logo or initial and the name. A "Find a brand" field appears when there are more than 12.
- **Empty:** "No brands yet." and **Browse all products**.

### Category, Brand and Search results (one list screen)

- **Data:** `GET /api/products` with `category`, `brand`, `search`, `sort`, `minPrice`, `maxPrice`, `page` and `perPage=20`.
  - The chips come from the categories, or from `GET /api/brands?category=<name>` (the brands in that category).
  - On a brand screen, the chips are the brand's categories (`GET /api/brands/<slug>`).
- **Search field:** "Search products...". The search runs once typing rests for 300 ms, and its value stays in the screen's route params.
- **Filters:**
  - category chips, brand chips, Sort, Price
  - behind a **Filters** button that shows a count badge and has `accessibilityState.expanded`, on every device (phone layout)
- **Active filters:**
  - removable chips "Category: Pens ✕", "Brand: Dollar ✕", "Search: pen ✕", each with the accessible name "Remove filter Category: Pens"
  - **Clear filters** resets category, brand and search (and sort and price) to the all-products list
- **Filters combine (AND):** category + brand + search.
  - A brand with nothing in the category shows "No {brand} products in {category}".
  - Otherwise the empty list shows "No products found matching your search", "No products found in this price range" or "No products found", each with **Clear filters**.
- **Card / list view toggle:** remembered on the device.
- **States:**
  - **Loading:** skeleton cards.
  - **Next page:** a footer spinner.
  - **Error:** the message plus **Try again**.
  - **Offline:** cached first pages only; a filter combination that isn't cached shows "This list isn't saved for offline use." plus Clear filters.

### Search (tab)

- Typing shows suggestions (`GET /api/products/search`, at most 8).
  - "Brands" rows: the brand and its first categories.
  - Product rows.
  - "View all results".
- **Search in** picker: All products, one category or one brand. The suggestions and "View all results" keep to that choice (`scopedSearchHref`).
- **Recent searches:** stored on the device, last 10, with Clear.
- **Offline:** suggestions are off. Results come only from cached lists, with the banner.

### Product

- **Data:** `GET /api/products/by-slug/<slug>?include_sizes=true` and `GET /api/products/<id>/related`.
- **Content:**
  - pictures (the gallery, below)
  - name and brand link
  - price, with the discount and savings when there is one
  - stock status
  - description
  - options: size, color swatches with the "Colors may vary" note when `colorDisclaimer`, and single / pack / bulk
  - quantity stepper
  - **Add to cart**
  - wishlist heart
  - share (the web link)
  - related products
- **Picker rules** (`startingChoice`):
  - A size or color is preselected only when there is just one.
  - Add to cart stays disabled until each choice is made; the button reads "Choose size", "Choose color" or "Choose options".
  - A bulk quantity starts at its minimum.
- **Gallery** (the website's `ProductGallery` below 1024px, `lib/product-images.ts`):
  - The cover first, then the other pictures in upload order (`images`, present when there are 2 or more; else `image`).
  - A square well that never changes size. Swipe sideways; the counter "2 / 5" sits bottom-right and is read out as it changes. A zoom hint (a magnifier) sits bottom-left.
  - Tap a picture to open it large on the whole screen: its title "{name}, image 2 of 5", the counter, previous / next buttons and Close. A tap zooms in around that spot (drag to look around), another zooms out; pinch zooms too.
  - **One picture:** no counter, no previous / next; it still opens large.
  - **No picture:** the placeholder (the kind's tint and drawing), not tappable.
  - The cover loads first; the others as they are swiped near.
- **States:**
  - **Out of stock:** button disabled, labelled "Out of stock".
  - **Not found / archived:** "This product is no longer available." and **Browse products**.
  - **Offline:** the cached details with the banner. Add to cart still works, because the cart is on the device and is re-priced at checkout. The gallery shows the pictures already saved on the device; a picture that never loaded shows the placeholder in its place, and the counter still counts it.

### Cart

- **Data:** cart lines on the device. Online, `POST /api/cart/quote` returns live prices, stock and per-line problems.
- **Content:**
  - lines: change the quantity (pack steps, bulk minimum) or remove
  - bill: Subtotal, Delivery (or "To be confirmed"), Rounding adjustment (only when not ₨0), Total
  - free-delivery hint and minimum-order hint ("Add ₨200 more to reach the minimum order of ₨1,000.")
  - **Checkout**
- **States:**
  - **Empty:** "Your cart is empty" and **Start shopping**.
  - **Line problem:** the server's message under the line (for example "Only 3 pieces of "Pen" are available."), and checkout held.
  - **Below the minimum:** checkout held.
  - **Day off:** checkout held with the closure message.
  - **Offline:** the lines show with their last known prices, marked "Prices will be checked when you're online". **Checkout** is disabled with "You're offline. Connect to the internet to check prices and place your order."

### Checkout

Checkout is online only. If the connection drops on this screen, **Place order** is disabled with the same message as the cart.

1. **Who:**
   - **Logged in:** name, phone, email and address filled from the account, plus the saved addresses (pick, or "Save this address to my account", max 5).
   - **Guest:** name (2–100) and address (10–500). Also offers "Log in for faster checkout".
   - **Both (decided):** the **phone is required** and must be a valid Pakistani mobile ("0300 1234567"); the **email is optional**. For logged-in customers this needs NEW server work.
2. **Where:**
   - Opens the map sheet with place search (when `placesEnabled`).
   - "Use my location" asks for the location permission at this moment only. If it is denied, the customer drags the pin or searches.
   - If the map can't load, the order continues without a pin (`noDeliveryPin: true`) and the charge is "to be confirmed".
3. **When:**
   - **Normal delivery (within 7 days):** no time.
   - **Urgent delivery** (when offered): its own charge and a time slot from `GET /api/ordering`, inside the delivery area only.
4. **Bill:**
   - `POST /api/cart/quote` with the items, `deliveryLocation` and `deliveryOption`.
   - The app shows the server's numbers only.
   - Outside the radius: "Delivery charges will be discussed. The shopkeeper will tell you." The total reads "₨X + delivery", and cash on delivery is the only payment.
5. **Instructions:** optional, at most 500 characters, with a counter.
6. **Payment:**
   - Cash on delivery.
   - Card, Easypaisa or JazzCash appear only when `onlinePayments.enabled` (**later**).
7. **Place order:**
   - Sends `POST /api/orders` with an `Idempotency-Key` (NEW) and disables the button while it waits.
   - On a timeout or network error the app retries with the **same** key.
   - **201:** the confirmation screen.
   - **422:** the server's messages appear at the top. With `code: store_closed` the closure is shown; with `code: slot_unavailable` the slots reload.
   - **429:** the server's message, with "Call or WhatsApp us".

### Order confirmation

- Shows "Thank you! Order #123", the items, the bill, the delivery choice, "Delivery charge to be confirmed" when pending, and the status.
- When WhatsApp confirmation is on: "We've sent a WhatsApp message to 03XX… Tap Confirm to confirm your order."
- Guest: the order id and token are stored on the device (secure store) and listed under My orders, "On this phone".
- **Notification permission:** the first time an order is placed, a short explainer appears ("Get updates when your order is confirmed, shipped and delivered"), with **Turn on** / **Not now**. The system prompt follows only after **Turn on**. It is never asked on first launch.

### My orders and Order details

- **Data:**
  - Logged in: `GET /api/orders?page=&perPage=10`, newest first.
  - Guest orders stored on the device: `POST /api/orders/<id>/guest`.
- **Each order:** number, date, item count, total (or "₨X + delivery"), and a status pill: Pending, Approved, On the way or Delivered. An unpaid online order whose payment time ran out (PayFast, later) shows "Payment expired".
- **Details:**
  - items, bill, address, delivery time, instructions
  - payment status (later)
  - "Your parcel": courier, tracking number (copy) and events, once booked (**later**)
- **States:**
  - **Empty:** "No orders yet" and **Start shopping**.
  - **Logged out:** "Log in to see your orders" plus the guest orders on this phone.
  - **Offline:** the last loaded list with the banner.

### Account

- **Logged out:** **Log in**, **Register**, Wishlist, Contact, Help.
- **Logged in:**
  - name and contact details
  - My orders
  - Saved addresses
  - Change password
  - Notifications (on / off, and a link to system settings when the OS permission is off)
  - Wishlist, Contact, Help
  - **Log out**
  - **Delete account**
- **Log in:**
  - email or phone, and password
  - errors appear inline ("Invalid email/phone number or password")
  - 429: "Too many attempts. Please wait a few minutes and try again."
- **Register:**
  - name, email, phone, address, password (≥ 8)
  - the server's `errors[]` appear under the fields
  - as on the website, the account works at once (no confirmation email today), and register is limited to 10 an hour per IP
- **Forgot password:** email. It always answers "If an account exists with that email, a reset link has been sent."
- **Reset password:** opened from the email link (deep link). New password ≥ 8. "Reset token is invalid or has expired" offers **Send a new link**.
- **Delete account** (NEW):
  - asks for the password
  - says honestly what happens (decided: the account is disabled): "Your account will be closed: you won't be able to log in, and notifications will stop. Your orders and the details you gave with them stay in the shop's records."
  - logs out and removes this phone's push token
  - shows "Your account has been closed."

### Wishlist

- Up to 100 items on the device; prices are refreshed with `GET /api/products?ids=…`.
- Products no longer sold are listed as "No longer available", with **Remove**.
- **Empty:** "Your wishlist is empty".

### Contact and Help

- **Contact form:** name, email, subject, message. **Call** and **WhatsApp** buttons, and the three outlets with "Open in Google Maps".
- **Help:** FAQ, How to order, Return policy and Privacy policy open in the in-app browser (the website pages).

## Main flows

1. **Browse:**
   - Home → category tile → Category list
   - → brand chip (category + brand) → Product → options → Add to cart
   - Home → brand chip → Brand screen → category chip → list
2. **Search with filters:**
   - Search tab → type "pen" → "View all results" → Search results
   - → Filters → category "Stationery" and brand "Dollar" → results narrow → chips show
   - → ✕ on Brand → brand removed → **Clear filters** → all products, field empty
3. **Brand strip "+N":** Home → "+8 more" (12 brands on a phone) → Brands, all 12 listed.
4. **Cart to order (customer):**
   - Cart → Checkout → saved address → pin → normal delivery → bill from the server
   - → COD → Place order → Confirmation → notification explainer
5. **Cart to order (guest):** as flow 4 with the guest details. The order and token are kept on the device.
6. **Order tracking:**
   - a push "Your order #123 is on the way" → tap → Order details
   - or Account → My orders → order
7. **Account:** Register → logged in → Change password → Log out → Forgot password → email link → app Reset password → Log in.
8. **Offline:**
   - plane mode → Home shows saved items with the banner
   - a product viewed earlier opens
   - Add to cart works
   - Checkout is disabled with its message
   - back online → banner gone, the cart re-priced

## Permission moments

| Permission                         | Asked when                                                                           | If denied                                                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notifications                      | After the explainer on the first order confirmation, or from Account → Notifications | No push. Account → Notifications says "Notifications are off in your phone's settings" and offers **Open settings**. Never asked again automatically. |
| Location (when in use)             | The customer taps "Use my location" on the map                                       | Pin dragging and place search still work. No repeated prompt.                                                                                         |
| Camera, photos, contacts, tracking | Never                                                                                | Not used                                                                                                                                              |
