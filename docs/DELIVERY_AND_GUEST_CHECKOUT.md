# Delivery charges and guest checkout

How delivery is charged (a fixed charge, or by road distance on a map), how people order
without an account, and how an order reaches the rider. All of it was added after the Rails port;
logged-in checkout, order history and the golden master behave as before. Operating it: section 35
of `docs/PRODUCTION_DEPLOYMENT_GUIDE.md`.

## Delivery charge modes

The admin picks one in Settings; only that one applies, never both.

- **Fixed delivery charges** (`store_settings.delivery_pricing = 'flat'`, the default): the admin's
  `fixed_delivery_charge` (₨, whole rupees), or `DELIVERY_STANDARD_CHARGE` until one is saved. No
  location is asked for or read.
- **Distance-based delivery charges** (`'distance'`):

```
road_km = openrouteservice car route on OpenStreetMap roads, km to 2 decimals
straight-line(shop, pin) > max_km  → outside the area (no route asked for: a road is never shorter)
road_km > max_km                   → outside the area, refused
charge = max(min_charge, rate_per_km × road_km)               to the paisa (only the bill's total is rounded)
```

Either way an order of the free-delivery amount or more is delivered free (0 turns that off).
Settings: the shop (dispatch) location, the rate per km, the minimum charge, the maximum distance.

Code: `lib/server/backend/delivery.ts` (`quoteDelivery`, `parseDeliverySettingsUpdate`),
`lib/delivery-pricing.ts` (the formula, shared with the admin's example line),
`lib/server/road-distance.ts` (road distance), `settings.ts`, `controllers/store.ts` (`/cart/quote`,
`/settings`) and `controllers/orders.ts` (`orderDelivery`).

### Only the server prices, and never by guess

| Case | Answer |
|---|---|
| No pin yet | quote: charge `null`, status `needs_location`; order: 422 |
| Invalid pin | 422 "The delivery location is not valid…" |
| Beyond the maximum distance | quote: `outside_area` + message; order: 422 |
| openrouteservice fails, times out (5 s), is out of quota, or finds no road within 1 km of the pin | quote: `unavailable` + message ("Try again"); order: 422 |
| Distance settings incomplete, or no `ORS_API_KEY` | the admin can't save distance mode; at runtime `unavailable` (never the fixed charge) |
| The browser's `deliveryCharges` differs | 422 "The delivery charge for your location is now ₨X…" |
| Tampered totals, a pin in fixed mode | ignored: the server prices items and delivery itself |

Road distances are cached per shop + pin for a day (the cart, checkout and the order ask
openrouteservice once), and quotes at a pin are limited to 120 an hour per address (`quoteLocationIp`). The order stores
the pin and the road distance (`orders.delivery_latitude`, `delivery_longitude`, `delivery_distance_km`)
with its `delivery_charges`; later setting changes don't touch placed orders.

### The maps

- `components/ink/location-picker.tsx` + `location-map.tsx`, used at checkout, on admin phone orders
  and for the shop in Settings: Leaflet with OpenStreetMap tiles (zoom buttons, drag to pan, a draggable pin,
  tap to move it), "Use my current location" (GPS), **Expand map / Exit full map** (fills the screen,
  stays interactive, Esc closes), and "enter coordinates or paste a Google Maps link".
- Free and keyless: Leaflet is bundled and the tiles are images, so the CSP needs no change. A
  `ResizeObserver` re-measures the map when it expands or collapses. If tiles can't load, the map is
  grey but still takes taps, and GPS and typed locations still work.
- `lib/client/delivery-location.ts`: GPS results and messages; a fix rougher than 1 km isn't used (the
  customer places the pin); the pin remembered on the device; coordinates and Google Maps links.
- Place order stays disabled until the order is priced.

### To the rider

The admin order page has **Share on WhatsApp** (`https://wa.me/?text=…`: WhatsApp opens with the
message, the admin picks the rider's chat) and **Copy message**. The message
(`lib/client/rider-message.ts`) has the order number, name, phone, full address, the location link
(the order's pin in Google Maps, or a Google Maps search for the address), directions from the shop,
the road distance, the delivery time, the items and the cash to collect. Orders don't store delivery
instructions, so there are none to add.

## Guest checkout

`/checkout` without a session shows the same page in guest mode ("No account needed. Have one? Log
in"). With a session nothing changed.

- **Fields:** full name (2–100), Pakistani mobile (`0300 1234567`, `+92 300 1234567`, `92…`, `0092…`,
  stored as `03XXXXXXXXX`), email (optional), address (10–500, "House #, street, area and a nearby
  landmark"), the pin in distance mode, the slot (one the server offers: Store → Delivery times, never
  on a day off), and cash on delivery. The page and the server use
  the same rules: `lib/guest-checkout.ts`, `lib/phone.ts`.
- **The request:** `POST /orders` with no session and `guest: true` (a JSON boolean). Without the
  flag, no session is still a 401, so a customer whose session expired isn't silently turned into a
  guest. Items and delivery are priced like any order and stock is taken by the same `create_order`.
  No user account is created: the order has `user_id` null and its shipping-address row holds the
  guest's details.
- **The answer:** `201 {orderId, guestToken}` (a customer still gets `{orderId}` only).
- **The confirmation link:** `/order-confirmation/<id>#t=<token>`. The token is 32 random bytes;
  only its SHA-256 is stored (`orders.guest_token_hash`, `lib/server/backend/guest-token.ts`). A URL
  fragment never reaches a server, a Referer or a log. The page sends the token in the body of
  `POST /api/orders/:id/guest`; the backend answers only for an order without a user whose hash
  matches (constant-time), and every failure is the same 404.
- **Remembered details:** after a successful order the guest's details are kept in this browser
  (`lib/client/guest-details.ts`), with "Not you? Clear saved details".
- **Abuse limits** (`app/api/orders/route.ts`, `lib/server/rate-limit.ts`): 10 guest orders an hour
  per IP, on top of the 30 per hour for all orders, and 5 placed orders a day per phone number. The
  phone count is checked before the order and counted only after it is placed, so failed attempts
  can't use up someone else's number.
- **Admin:** a "Guest" pill and the phone in the order list; the order page shows the guest's name,
  phone, email, address and the pin with Google Maps and two-wheeler directions links. Only guest
  orders get `guest: true` in the order JSON, so every other order keeps the Rails shape.

## Database

- `20261007000001_distance_delivery.sql`: `store_settings.delivery_pricing` (`flat` | `distance`),
  `store_latitude` / `store_longitude` (both or neither); the three `orders.delivery_*` columns;
  `create_order` storing them. (Its distance bands were replaced before release.)
- `20261007000002_guest_orders.sql`: `orders.user_id` and `shipping_addresses.email` become nullable,
  `orders.guest_token_hash` with "a user or a token" check; `create_order` stores the hash and refuses
  a guest order without an address or hash. Customer orders go through it unchanged.
- `20261008000001_delivery_modes.sql`: `fixed_delivery_charge`, `delivery_rate_per_km`,
  `delivery_min_charge`, `delivery_max_km` (with checks), the bands dropped, and "distance needs the
  shop location, the rate, the minimum and the maximum".

All of them only add or relax what the code already live uses.

## Tests

- Jest: `lib/server/backend/__tests__/delivery.test.ts`, `lib/server/__tests__/road-distance.test.ts`,
  `lib/client/__tests__/delivery-location.test.ts`, `rider-message.test.ts`, `guest-details.test.ts`;
  `lib/__tests__/phone.test.ts`, `guest-checkout.test.ts`; `guest-token.test.ts`, the guest checks in
  `router.test.ts`; the rules in `lib/server/__tests__/rate-limit.test.ts`.
- pgTAP: `supabase/tests/database/distance_delivery.test.sql`, `guest_orders.test.sql`.
- Playwright: `e2e/delivery-charges.spec.ts` and `e2e/guest-checkout.spec.ts`. The test stack answers
  road distances with a mock openrouteservice (`scripts/parity/lib/mock-routes.ts`: straight line × 1.3,
  one pin that fails, one with no road) and the tests stub the map tiles, so no test leaves the
  machine. Real routes are checked by hand with the real key.
- Parity is unchanged (182 / 119 / 0 / 16): the seed stays on the fixed charge (₨89) and the recorded
  anonymous checkout sends no `guest` flag.
