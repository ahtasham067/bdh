# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

E-commerce MVP for "Bharawan Di Hatti" (Sahiwal, Pakistan). One Next.js 16 App Router app (React 19, TypeScript, Tailwind v4, shadcn/ui) with its backend running in process on **Supabase** (Postgres + Auth). Product and category images are on Cloudinary; email goes through Resend.

The backend used to be a separate Rails 8 API in `backend/`. It was ported to TypeScript (`lib/server/backend/`) and removed. The port reproduces the Rails API exactly, and `scripts/parity/` checks that against recordings of the Rails app (the golden master).

## Running it

```bash
supabase start          # local Supabase in Docker (API 56421, DB 56422)
npm install
npm run db:reset        # fresh database: migrations, supabase/seed.sql, and the seeded logins
npm run dev             # http://localhost:3000 (admin at /admin/login)
```

Env lives in `.env.local` (template and descriptions: `.env.example`). Only the `NEXT_PUBLIC_` variables reach the browser; everything else is server-side only:
- `NEXT_PUBLIC_SITE_URL`: the site's address (canonical URLs, sitemap, robots, reset links), read through `lib/site.ts`.
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, from `supabase status -o env`.
- `CLOUDINARY_CLOUD_NAME`, `_API_KEY`, `_API_SECRET`, and `CLOUDINARY_FOLDER` (`bdh/development` locally).
- `RESEND_API_KEY`, `EMAIL_FROM` (sender on a verified domain), `CONTACT_EMAIL_TO`, `DELIVERY_STANDARD_CHARGE` (the fixed delivery charge until the admin saves one).
- `ORS_API_KEY`: openrouteservice (free, no card) for road distances, needed only for distance-based delivery charges. The maps are OpenStreetMap and need no key.
- `NEXT_PUBLIC_META_PIXEL_ID` (the Meta Pixel, built into the pages) and `META_CAPI_TOKEN` (its server-side Purchase), both optional: unset, nothing goes to Meta. `META_CAPI_TEST_EVENT_CODE` only while testing.

Production runs on Vercel (region `bom1`) and a Supabase project in Mumbai; `docs/PRODUCTION_DEPLOYMENT_GUIDE.md` has the setup, the CI/CD flow and the runbooks.

Seeded logins:
- Customers: `ali@example.com` (or phone `03001234567`) / `password123`, and `sara@example.com` / `password456`.
- Admins: `superadmin` / `superadmin123` (admin), `stockmanager` / `stockmanager123` (stock_manager) and `owner` / `owner12345` (super_admin).
- More admins: `ADMIN_PASSWORD=… npm run admin:create -- --username x --email x@y [--role super_admin|admin|stock_manager]` (`admin:create:production` reads `.env.production.local`). Passwords need 8+ characters (`lib/password-policy.ts`).

## Architecture

### Request flow

The browser only calls same-origin Next route handlers: `fetch('/api/...')`, or `authFetch` for logged-in calls. The handlers in `app/api/**/route.ts` call the backend with `backendFetch(path, init)` or `passThrough(request, path)` from `@/lib/server/backend`. These dispatch in process through `lib/server/backend/router.ts` (the old Rails routes), with no HTTP hop. The server-rendered product page calls `backendFetch` directly.

When adding an endpoint, the usual change set is:
1. Route and controller in `lib/server/backend/`, plus a policy rule in `auth.ts`.
2. The Next route handler that calls it.
3. The client component that calls `/api/...`.

Keep the Next handler a thin pass-through; business logic belongs in the backend.

### Backend (`lib/server/backend/`)

- **Routing.** `router.ts` maps method + path to `controllers/*.ts` (auth, categories, products, sizes, orders, revenues; and, added after the port, `store` for `/cart/quote` and `/settings`, `imports` for the product workbook). `http.ts` does Rails-style params parsing, ParamsWrapper and error rendering.
- **Response contract.** Responses keep the Rails API's contract exactly: statuses, JSON value types (decimals as strings like `"150.0"`, via `lib/server/rails-compat/`), validation messages and error bodies. The frontend and the golden master depend on these shapes, so don't "clean them up". Run `npm run parity:check` after changing the backend.
- **Data access** is server-only, with the Supabase secret key (`lib/server/supabase.ts`).
  - Every table has RLS with no policies, and `anon`/`authenticated` have no grants, so the browser can never reach the database.
  - Multi-row writes are Postgres functions: `create_order` (locks and takes the stock, refuses archived products), the size functions and `sync_product_sizes` (the product form's sizes in one call), `apply_product_import` (a whole import or nothing), `revenue_by_month`, and the rate limiter's `rate_limit_hit` / `_blocked` / `_clear`.
  - Pricing comes from the `products_api` / `product_sizes_api` views, which leave archived products out.
- **Soft delete.** Deleting a product or category sets `deleted_at` / `deleted_by`; nothing is removed. Every normal read goes through the views or filters `deleted_at is null` (shop, admin lists, cart, sitemap, import). Only `super_admin` lists and restores them (`controllers/archive.ts`, `/admin/deleted`), and deletes archived products permanently, one or a selection (`archive-actions.ts`, `purge_archived_product`): the product's Cloudinary image goes first (kept when another product or category uses it; a Cloudinary failure deletes nothing), then the product and its sizes. Orders keep their items and revenue; restoring never touches images.
- **Rate limits** (`lib/server/rate-limit.ts`): the login, register, password, contact and order route handlers count attempts in `public.rate_limits` and answer 429; failed logins per account, other limits per client IP (scaled by `RATE_LIMIT_IP_SCALE` on the test stack only), plus guest orders per phone number (5 placed a day).
- **Auth** is Supabase Auth.
  - `public.users` (customers) and `public.admin_users` are profiles, linked to their Auth user by `auth_user_id`.
  - Tokens carry `app_metadata` `{actor, user_id | admin_id}`. `auth.ts` loads the row on every request (`currentUser` / `currentAdmin`, `requireUserOrAdmin` / `requireAdmin`), and `authorize()` checks the role matrix in `RULES` (`super_admin` ⊃ `admin` ⊃ `stock_manager`'s product rights; archive and restore are `super_admin` only).
  - Product costs (`purchasingPrice`) are serialized for admins only (`productJson(…, withCost)`).
  - Admins log in by username; their Auth email is synthetic (`admin-<id>@…`, see `lib/server/auth-emails.ts`).
- **Browser sessions** (`lib/client/auth-session.ts`): `userAuth` / `adminAuth` in localStorage hold the access and refresh tokens. `authFetch(kind, …)` adds the token, refreshes it before it expires, and sends the user to the login page on a 401. `logOut(kind)` (header and admin menu) also calls `POST /api/auth/logout` with the token, which ends that session in Supabase Auth (`endSession` in `accounts.ts`), so its refresh token stops working.
- **Images.** `images.ts` validates uploads (type by magic bytes, ≤ 4 MB, under Vercel's 4.5 MB body limit), and `lib/server/cloudinary.ts` stores them. Replaced or removed images are destroyed after the response (`after()`, `purgeUnlessShared`: kept while another product or a category uses them); archived products and categories keep theirs. A product needs no picture: the form's "Remove picture" sends `product[image_file]=""`, and the storefront draws its placeholder. The storefront asks Cloudinary for sized copies (`cloudinaryUrl` / `cloudinarySrcSet` in `lib/images.ts`).
- **Pricing** lives in the database views and the serializers, not in the frontend: effective and original price, discount, savings, price range, default size. Reuse the API's fields instead of recomputing discounts client-side. A discounted price of 0 is no discount.
- **Carts and orders are priced by the server.** `pricing.ts` (`quoteItems`) prices each line from the catalog and checks it (size, color, single piece / pack, stock counted in pieces per size or per product); `POST /cart/quote` serves the cart and checkout pages, and order create uses the same quote. Prices and totals sent by the browser only detect a changed price.
- **Minimum order** (`lib/minimum-order.ts`, `store_settings.minimum_order_amount`, 0 = none, set in admin Settings → Orders): an online order (a customer's or a guest's) needs the quote's `subtotal` (catalog prices after discounts, packs at their pack price, before delivery) to reach it. Order create refuses one below it (422, before any road-distance call); staff's `adminCreated` phone orders are exempt (the manual order page only notes it). The cart and checkout read it from `/settings` and hold checkout until it's met.
- **Delivery** (`delivery.ts`, `settings.ts`; the browser reads `GET /settings`). The admin picks one mode: a **fixed charge** (`store_settings.fixed_delivery_charge`, or `DELIVERY_STANDARD_CHARGE` until saved), or **by road distance** from the shop's pin to the customer's (`deliveryLocation {lat, lng}` on the quote and the order): openrouteservice (`lib/server/road-distance.ts`, car route on OpenStreetMap roads, cached a day) at a rate per km, never below a minimum (`lib/delivery-pricing.ts`), refused beyond a maximum distance. A distance that can't be worked out is never priced (status `unavailable`, 422). The free-delivery threshold applies to both. The order stores the pin, the road km and the charge. Maps are Leaflet + OpenStreetMap (`components/ink/location-picker.tsx`, expandable), no key. Design: `docs/DELIVERY_AND_GUEST_CHECKOUT.md`.
- **Delivery times and days off** (`lib/delivery-slots.ts` rules shared by browser and server, `schedule.ts`, `controllers/schedule.ts`; admin pages Store → Delivery times and Store → Days off). Everything runs on the shop's clock (`Asia/Karachi`), never the device's.
  - The admin's slots (start, end, on/off) and the order cutoff (minutes before a slot starts) decide what `GET /ordering` offers: the first open day's remaining slots, plus the next open day's when some have passed, skipping days off, at most 14 days ahead. An order stores the chosen value as `YYYY-MM-DD HH:MM-HH:MM`; older `today-11:00-AM` / `tomorrow-3:00-PM` / `11:00-AM` values still read (and, from an older page, are still accepted for the slot of that start time).
  - Days off are weekdays every week and single dates, each with an optional message. On one, the storefront shows a notice once (`components/ink/closure-notice.tsx`, OK remembered for that day), the cart and checkout hold, and order create refuses customer and guest orders (422 `code: store_closed`); a delivery time no longer on offer is a 422 `code: slot_unavailable`. Staff's `adminCreated` phone orders are exempt from both (the manual order page warns). Placed orders are never changed.
  - `GET /schedule` / `PUT /schedule` (admins, `settings.update`) read and change it. The test stack sets `STORE_CLOCK_TIME=08:00` (the time of day only) so its offered slots don't depend on when tests run.
- **Guest checkout.** `POST /orders` with no session and `guest: true` (a JSON boolean) creates an order without a user (`user_id` null; the shipping address holds the guest's details, validated by `lib/guest-checkout.ts` on both sides) and answers `{orderId, guestToken}`. Without the flag, no session is still 401 (the golden master's `create.anon`). The confirmation link is `/order-confirmation/<id>#t=<token>`; only the token's hash is stored (`guest-token.ts`), and `POST /orders/:id/guest` with the token in the body is the only way to read it. Guest orders carry `guest: true` in their JSON; other orders don't.
- **Brands** (added after the port; `brands` table, `products.brand_id`, `controllers/brands.ts`, `lib/brands.ts`): a product may have one brand; categories stay shared, so a brand's page (`/brands/<slug>`, the slug stored with the brand) lists the categories that hold its products (with counts) as filters over its product grid (`ProductsPageClient` in brand mode). `GET /brands` (public, with `productCount`), `GET /brands/:slug`, POST/PUT/DELETE for admins (`brand.*`; a brand still on a product is refused, 422). `GET /products?brand=<slug>`; a search also matches brand names. `productJson` adds `brand {id, name, slug}` only when set (the Rails shape stays). Admin: Catalog → Brands, the product form's Brand picker, the workbook's `Brand` column (by name; empty keeps). Storefront: `/brands`, the category row's and footer's Brands link, "Shop by brand" on `/products`, a brand hint on searches, the product page's brand link; Product JSON-LD `brand`, brand pages `CollectionPage`, the sitemap lists brands with products.
- **Products by id.** `GET /products?ids=3,1,9` (added after the port, for the wishlist; `idListParam` in `http.ts`, at most 100) lists just those products, with the usual filters: drafts and archived products don't come back.
- **Product workbook.** `product-sheet.ts` builds the `.xlsx` export (one row per product, or per size) and plans an import (validation per row, matching by ID, else by the name of exactly one live product, case and spaces aside; an empty cell keeps the stored value except discounts; unchanged rows skipped); `controllers/imports.ts` serves both, with size, unpacked-size and row caps (`IMPORT_LIMITS`). `size-config.ts` validates a size's selling setup, shared by the product form and the import.
  - Pictures: the export embeds a Cloudinary thumbnail of each product's one picture in the `Picture` column (`sheet-pictures.ts`; only res.cloudinary.com is fetched, under a size guard; what can't be added is named in its cell and counted in `x-missing-pictures`). `Image Changed` (exported as No) is the only way an import changes a picture: Yes takes the link in `Image URL`, which Cloudinary downloads itself (`uploadImageFromUrl`), every new picture uploaded before `apply_product_import` runs and all deleted again if one fails (`import-pictures.ts`). An import never removes a picture.
  - Export by category: `GET /products/export?categories[]=Name` (repeated; the older `category=Name` still works) exports the products of those categories, none meaning all. A category that no longer exists, or a choice with no products, is a 422 with a message instead of a file. The Import / Export page picks them with `CategoryMultiSelect` (`components/admin/category-picker.tsx`).
  - Frequently Changing Rates List: `GET /products/export?list=frequent-rates` exports only the products marked "Rate changes frequently" (`products.rate_changes_frequently`), from every category, in the same workbook, so it imports back like any product file. With none marked it answers 422 with a message. The workbook's `Rate Changes Frequently` column (Yes / No) marks products by import; an empty cell or an older file without the column keeps the stored value.
  - Categories have their own workbook (`category-sheet.ts`, `GET /categories/export`, `POST /categories/import`, `apply_category_import`; admins only): ID, name and description, plus slug, product count and picture for reference. Names and slugs stay unique; nothing is deleted.

### Database (`supabase/`)

- **Schema changes** are migrations in `supabase/migrations/`, with pgTAP tests in `supabase/tests/database/` (`supabase test db`). The first migration is the schema Rails left. Merging to `main` applies new migrations to production (`.github/workflows/production.yml`), so keep them backward compatible with the code already live (expand, then contract).
- **Seed data.** `supabase/seed.sql` is the local and test data, and the fixture set the golden master was recorded on, so keep its ids and values stable. `npm run db:seed` (`scripts/dev/seed.ts`) gives the seeded accounts their Auth logins; the passwords are in `scripts/dev/accounts.ts`.
- **Tables:** `categories` → `products` → `product_sizes`, and `users` → `orders` → `order_items` / `shipping_addresses`, plus `admin_users` and `revenues`. Timestamps are UTC in `timestamp without time zone`.
- **Stock** is required only for a product that tracks it (`products.track_stock_quantity`); left empty on one that doesn't, it keeps its count (a new one: 0), and such a product is never limited. The cost per piece (`purchasing_price`, numeric(10,2)) takes at most 2 decimal places (`lib/decimal-places.ts`; a third is refused, not rounded).
- **Product options** (added after the port): `products.colors` (jsonb list of `{name, hex}`) and single piece / pack selling (`sell_single`, `sell_pack`, `pack_size`, `pack_price`, `pack_discounted_price`), on the product or, for a product with sizes, on each size (each size is a variant with its own stock, prices and discounts). Stock counts pieces: a pack takes `pack_size` of them. `products.color_disclaimer` (the form's "Show color variation disclaimer", off for new products) decides whether a product with colors shows the "colors may vary" note (`COLOR_DISCLAIMER` in the picker). The product JSON carries these only when a product uses them (`colorDisclaimer` with `colors`), so every other response keeps the Rails shape the golden master checks.
- **Rate changes frequently** (`products.rate_changes_frequently`, default false): the product form's "Rate changes frequently" checkbox and the workbook column of the same name; it only decides what the Frequently Changing Rates List export holds and never changes a price. `rateChangesFrequently: true` is in the product JSON for admins only, and only when it is on (the admin list shows a "Rate changes often" pill). `apply_product_import` sets it only when an entry's attrs carry the key.
- **`store_settings`** is a single row (`id = 1`) holding `free_delivery_threshold`, `delivery_pricing` (`flat` = fixed | `distance`), `fixed_delivery_charge`, the shop's `store_latitude` / `store_longitude`, `delivery_rate_per_km`, `delivery_min_charge`, `delivery_max_km`, `minimum_order_amount`, the delivery schedule (`delivery_slots`, `delivery_lead_minutes`, `closed_weekdays`, `closure_dates`, `weekly_closure_message`; defaults are the old two slots, 60 minutes, no days off) and the opening hours (`store_hours`, seven days); `seed.sql` inserts it too, since a reset truncates it.
- **Order instructions** (`orders.instructions`, optional, at most 500 characters): the customer's note from checkout (or staff's on a manual order), checked by `lib/order-instructions.ts` on both sides and by a check constraint. Plain text, only ever rendered as text; in `orderJson` only when given (older orders keep the Rails shape), always in the admin's order details, and in the rider message. Status updates never touch it.
- **Guest orders** have `orders.user_id` null and a `guest_token_hash`; `shipping_addresses.email` may be null for them. Orders priced by distance keep `delivery_latitude` / `delivery_longitude` / `delivery_distance_km` (road km).
- **Roles:** `admin_users.role` is one of `super_admin`, `admin`, `stock_manager` (a check constraint).

### Page conventions

Pages split into a server component that exports `metadata` (built with `generateMetadata` and `pageSEO` from `lib/seo.ts`) and a `*-client.tsx` / `client.tsx` marked `"use client"` holding the actual UI. Follow that split for new pages so SEO metadata stays server-rendered; private pages use `noIndex`.

The storefront pages (`/`, `/products`, `/categories/[slug]`, `/products/[slug]`) load their first data on the server (`lib/server/storefront.ts`, `force-dynamic`: stock and prices change all the time) and emit JSON-LD (`lib/seo-schema.ts`, `components/seo/json-ld.tsx`). Category pages live at `/categories/<slug>` (`lib/categories.ts`); `/products?category=` redirects there. The home page also loads the featured products (`featuredProducts()`, backend `GET /products?featured=true`) for its featured row and deal card; the admin sets them with the product form's "Featured on the home page". The look is DESIGN.md: every storefront page shares the utility bar, header (with a category-scoped search), category row and footer of `StoreShell`, and wears the pastel skin (DESIGN.md §12, `app/theme-pastel.css`; the home page is its source of truth): `StoreShell` sets `data-skin="pastel"`, which recolors the Emerald & Mint tokens through `:root:has([data-skin='pastel'])`, and the `pastel:` variant carries its shapes. The admin never renders `StoreShell`, so it keeps Emerald & Mint; shared components (forms, buttons, notices) take their storefront shapes through `pastel:` classes only, never by changing their base classes. The shared section classes (`sectionTitle`, `cardFills`…) are `components/ink/section-styles.ts`. `app/robots.ts` and `app/sitemap.ts` build on `lib/site.ts`; preview deployments are noindex. robots.txt names the AI crawlers (GPTBot, ClaudeBot, PerplexityBot, Google-Extended…) in a second group that repeats the private paths. `public/<key>.txt` is the IndexNow key file (the file name is the key; it holds nothing else; `INDEXNOW_KEY` in `lib/indexnow.ts` repeats it, checked by Jest). The admin's product and category saves (form, delete, restore, both Excel imports) send the pages they change (the product's, its category's, the home page) to IndexNow after the response (`lib/server/indexnow.ts`, `after()`); only the production site sends, drafts are left out, and a failure is only logged.

The admin's order page (`app/admin/orders/[id]`) reads `GET /api/admin/orders/:id` → backend `GET /orders/:id/details` (admins only, checked before the lookup): the order as placed, from its own rows (`adminOrderDetailJson`). Order items also snapshot `original_price` and `sku` (migration `20261002000001`), so discounts and SKUs show for orders placed since then. Its delivery section can send the delivery details to the rider: **Share on WhatsApp** (`wa.me/?text=`) and **Copy message** (`lib/client/rider-message.ts`).

Admin pages render inside `AdminShell` (`components/ink/admin.tsx`): a sidebar menu on desktop, a sheet behind a menu button on phones. Its `NAV` lists the sections; stock managers don't see Orders or Settings, and only the super admin sees Deleted items (`superAdminOnly`). `app/admin/layout.tsx` keeps the admin out of search engines.

### Shared frontend config

Centralized settings that should not be duplicated inline:

- `lib/currency.ts` — PKR formatting (`CURRENCY_CONFIG`, format helpers). Always format money through it.
- `hooks/use-store-settings.ts` — the delivery charge and free-delivery threshold from `/api/settings` (one request per page load); `hooks/use-ordering.ts` — today's ordering status and delivery times from `/api/ordering` (`lib/delivery-slots.ts`).
- `lib/client/purchase.ts` and `components/ink/purchase-picker.tsx` — a product's variants (size × single piece / pack), prices and what is left to buy; the picker is shared by the product page, the cards' quick-add dialog (`components/ink/options-dialog.tsx`) and the manual order page. `startingChoice` is the one rule for what is preselected: a size or a color only when there is just one (the customer picks among several, and Add to cart adds nothing until they have; the server refuses a line without a color for a product with several, and gives a line the lone color). A card whose product needs a choice says so (`choiceLabel`: Choose size / color / options) and opens the dialog. A product with several colors shows them on its card as swatches (`components/ink/color-swatches.tsx`, "+N" past the row): a picked color goes into the cart straight from the card when it is the only choice (`colorOnlyChoice`), and otherwise the dialog starts with it (`initialColor`). `hooks/use-cart-quote.ts` asks the server for the cart's live prices and stock.
- `lib/site.ts` — `siteUrl()`, `absoluteUrl()`, `isIndexable()`; never hardcode the domain.
- `lib/store-contact.ts` — the shop's phone and WhatsApp (0326 7888 628), its three outlets (`STORE_OUTLETS`: Urdu Bazaar, Pak Pattan Bazaar, Sadar Bazaar), the Google review link and the map pin (the outlets' pins are `TODO(BDH)`), read by every page and the Store JSON-LD (the outlets as `department`s); never hardcode them. The shop's name is `lib/brand.ts` (`BRAND`, mark "BDH"; `SITE_CREDIT` is the developer's line at the very bottom of the footer); the icons draw the mark from `lib/logo-mark.ts` (`scripts/pwa/icons.ts`).
- `lib/store-hours.ts` — the opening hours: one timetable for all outlets, set by the admin (Store → Store hours, `PUT /store-hours`, `store_settings.store_hours`): each weekday closed or one or two ranges (a break). `GET /settings` carries them; the server pages pass them down (`storeSettings()`), client components fall back to `useStoreSettings`. The visit cards, the product page, the contact page, the FAQ, llms.txt and the Store JSON-LD (`openingHoursSpecification`) read them.
- `lib/description.ts` — product descriptions as blocks: bullet (•, -, *) and numbered lines become lists, other lines paragraphs (`components/ink/product-description.tsx` on the product page, `descriptionSummary` on cards). Always rendered as text.
- `lib/return-policy.ts` — the return policy's path and window (14 days). `/return-policy` sets out the shop owner's terms, as confirmed: change them only when the owner does. The home banner's return line and the footer's Help column link to it.
- `lib/privacy-policy.ts` — `/privacy-policy` (Google Play requires one), written from what the site actually collects and shares. Update it with any change to that: a new form field, analytics, another service. The footer's Help column links to it.
- `lib/order-tutorial.ts` — the ordering tutorial's YouTube video (`ORDER_TUTORIAL_VIDEO`, a link or ID; empty = "coming soon" and no popup), played on `/how-to-order` from `youtube-nocookie.com` (allowed in the CSP's `frame-src`). `components/ink/order-tutorial-popup.tsx`, in `StoreShell`, points first-time visitors there once, on browsing pages only (remembered in `localStorage.orderTutorialSeen`; `playwright.config.ts` pre-sets it so other e2e tests never see it).
- **Dark mode** (storefront only; `next-themes` via `components/theme/site-theme.tsx`, the admin forced light by `lib/theme.ts`): colors are the Emerald & Mint tokens in `app/globals.css` with night values under `.dark`, recolored on the storefront by the pastel skin by day and by night (`app/theme-pastel.css`). Use `bg-surface` (not `bg-white`), `text-on-brand` on `brand` fills (not `text-white`) and the hover / line tokens, never hex values in class names (DESIGN.md "Dark mode"). `e2e/dark-mode.spec.ts` checks contrast with axe.
- **Card or list view** — `lib/product-view.ts` (the `product_view` cookie, read by the server pages through `savedProductView()` in `lib/server/storefront.ts`), `hooks/use-product-view.ts` and `components/ink/view-toggle.tsx`; `InkProductCard` takes `layout`.
- `lib/seo.ts` — `SITE_CONFIG`, `generateMetadata`, `pageSEO`; `lib/seo-schema.ts` — JSON-LD builders (`storeSchema` is the LocalBusiness, `faqSchema` the FAQ's).
- `lib/faq.ts` — the `/faq` page's 15 questions (`faqEntries`), each answered in its first one or two sentences; the delivery rule, minimum order, order cutoff and categories come from the live settings (`storeSettings()` / `orderCutoffMinutes()` in `lib/server/storefront.ts`), never hardcoded. Its FAQPage JSON-LD is the visible text word for word, on `/faq` only; the contact page shows four entries. Change an answer only to what the shop really does.
- `lib/llms-txt.ts` — `/llms.txt` (`app/llms.txt/route.ts`, per request): the shop summarised for AI assistants, from the same facts as the FAQ, with links to the key pages and live categories.
- `lib/client/wishlist.ts` — the wishlist in localStorage (`wishlist`), for guests and customers alike: one entry per product (id, name, slug, image; never a price), newest first, at most 100. The heart is `components/ink/wishlist-button.tsx` (cards, the product page); the header shows the count from 640px and the phone menu lists it. `/wishlist` lists the saved products through `GET /products?ids=…` (live prices and stock) and names the ones the shop no longer lists.
- `lib/client/cart.ts` — the cart in localStorage. Every page reads and writes it through these helpers (`addToCart`, `setLineQuantity`, `cartItemCount`…); a line is a product plus its size, color and single piece / pack.
- `lib/client/errors.ts` — turns failed requests into messages for users; pages never show API error bodies as they are.
- **Meta Pixel** — `lib/meta-pixel.ts` (the ID, Purchase's id and parameters, shared with the server), `lib/client/meta-pixel.ts` (`trackPixel` and the parameter builders) and `components/analytics/meta-pixel.tsx` in `app/layout.tsx` (Meta's script, PageView once per address shown, with Meta's own history watch off (`disablePushState`) and its one-PageView-per-load rule lifted (`allowDuplicatePageViews`), Contact on any WhatsApp / phone link). Events: ViewContent (product page), Search (`hooks/use-search-event.ts`, after typing rests), AddToCart (card, picker; not the admin's manual order), InitiateCheckout, Purchase (checkout, the moment the server answers 201, from its final quote: once per order, never on a refresh; not from the confirmation page, whose guest link holds the order token), Lead (contact form). Nothing on `/admin`, and nothing while the address holds a guest's `#t=` token (`hasPrivateFragment`: Meta records each event's page address). `lib/server/meta-capi.ts` sends the same Purchase (event id `order-<id>`, hashed email and phone) from `app/api/orders/route.ts` after the response, not for staff's phone orders. The CSP allows connect.facebook.net and www.facebook.com for it.
- `components/admin/category-picker.tsx` — the admin's searchable category pickers on shadcn Popover + Command (cmdk): `CategoryCombobox` (one category, the product form's `#category`) and `CategoryMultiSelect` (several by name, none meaning all; the export). e2e tests pick with `chooseCategory` in `e2e/support.ts`.
- **Installable app and Android app** — `lib/pwa.ts` (name "BDH", package `pk.bdh.app`, colours). `app/manifest.ts` is `/manifest.webmanifest`: icons from `scripts/pwa/icons.ts`, screenshots from `scripts/pwa/screenshots.ts`. `public/sw.js` is registered by `components/pwa/service-worker.tsx` in production builds as `/sw.js?v=<build>` (`NEXT_PUBLIC_APP_BUILD` in `next.config.mjs`), so each deployment replaces it and its caches. It keeps only `/_next/static`, app icons and Cloudinary photos. Pages are network-only, with `/offline` (`lib/offline-page.ts`) when there is no connection. It never touches the API, admin, cart, checkout, auth or account pages. Playwright blocks it except in `e2e/pwa.spec.ts` and `e2e/console.spec.ts`. The Play app is a Trusted Web Activity built with Bubblewrap outside the repo, and `public/.well-known/assetlinks.json` lists its signing fingerprints (`docs/ANDROID_APP.md`).
- `components/ui/` is shadcn/ui (`components.json`); prefer composing these over new primitives.

## Testing

```bash
./run-tests.sh          # tsc (app + scripts), Jest, harness unit tests, pgTAP when Supabase is running, ESLint
npm test                # Jest unit tests
supabase test db        # pgTAP database tests
npm run parity:check    # API parity against the Rails golden master (resets the local DB)
npm run parity:serve    # the stack for the browser tests; then, in another terminal:
npm run test:e2e        # Playwright flows (resets the local DB)
# With `next dev` already on port 3000: PARITY_NEXT_PORT=3100 npm run parity:serve, then E2E_BASE_URL=http://127.0.0.1:3100 npm run test:e2e
```

- **Jest** (`jest.config.js`) only picks up `lib/` and `__tests__/`: Node-environment unit tests for TypeScript helpers. `jest.environment.js` exposes Node's `Request`/`FormData`/`File` globals, which Jest 27 lacks.
- **`lib/server/rails-compat/`** helpers are tested against fixtures Ruby generated before Rails was removed.
- **Parity:** see `scripts/parity/README.md`. Expect 182 match, 119 expected, 0 diff, 16 skipped.
- **Pre-commit:** `.husky/pre-commit` runs `./run-tests.sh` when husky's hooks are installed.
- **CI** (`.github/workflows/ci.yml`) runs all of the above on every pull request into `main`, plus `npm audit` and gitleaks. `production.yml` is the only way production changes: on each merge into `main` it runs checks → `supabase db push` → Vercel. Vercel builds no branch itself (`vercel.json`), and the workflow reads the IDs from GitHub environment variables (`vars.*`) and the credentials from secrets.

## Known inconsistencies (don't trust these blindly)

- ESLint (`eslint.config.mjs`) has 0 errors but ~70 warnings (`any`s in older route handlers, the React Compiler's set-state-in-effect advice); CI fails on errors only.
- `next.config.mjs` keeps `images.unoptimized: true`: photos are sized by Cloudinary, not by Vercel.
- `next dev` writes route types to `.next/dev/types/`; after deleting a route while it runs, a `next build` can fail on that stale file until it is removed (or the dev server restarted).

## Conventions

- Commit messages: `feat: ...` / `fix: ...`, lowercase, short.
- Import with the `@/*` alias from the repo root.
- Money is PKR (₨), no decimals.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
