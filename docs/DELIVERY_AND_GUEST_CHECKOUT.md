# Delivery charges, pickup and guest checkout

How delivery is charged (the courier's rate card, by the parcel's weight and the customer's city), how
a customer picks up instead, how people order without an account, and how an order reaches the rider or
the courier. All of it was added after the Rails port; logged-in checkout, order history and the golden
master behave as before except where the parity report declares F-20. Operating it: sections 35 and 38
of `docs/PRODUCTION_DEPLOYMENT_GUIDE.md`.

## Delivery or pickup

Checkout offers exactly two ways to get an order (`lib/delivery-type.ts`):

- **Delivery** by courier (Leopards), to the cities Leopards delivers to, cash on delivery. The customer
  chooses a **City** from a searchable list: Leopards' own cities, by Leopards' names, refreshed from
  its `getAllCities` (`lib/delivery-cities.ts`, `components/ink/city-picker.tsx`; docs/COURIER.md,
  "Cities") and types the **address**. Both are required, by the page and by the server. With no city
  saved yet, Delivery says "Delivery is not available right now, please choose Pickup." and only Pickup
  can be chosen.
- **Pickup from shop**: collected from Outlet 1 (Urdu Bazar, Sahiwal), free. Only the name and phone are
  needed. The checkout and the order page show the outlet's address, its Google Maps link, the opening
  hours and "We will call you when your order is ready".

Customers never see which courier service carries the parcel nor how long that service takes: only one
"Delivery charges" amount and the shop's own promise, "within 7 days".

## The rate card

Leopards' COD tariff (the owner's contract, Appendix B), kept in `store_settings.courier_rate_card`
(`20261125000002`) and edited in **Store → Delivery charges (Leopards)** (`/admin/delivery-charges`,
`delivery.update`: the super admin, admins and staff with the Delivery section). Every value is
editable: each service's weight slabs (an "up to" weight and a price within the origin city and one
for every other city, or one price for a service priced the same everywhere), the step above the last
slab and its price, the fuel surcharge and GST. Seeded with the contract:

| Service (admin only)                             | Up to                | Within the origin city / other cities | Each further kg | Fuel | GST |
| ------------------------------------------------ | -------------------- | ------------------------------------- | --------------- | ---- | --- |
| Express / Overnight (24 hours to 3 working days) | 250 g / 500 g / 1 kg | 100/150, 100/160, 120/180             | 60 / 100        | 15%  | 16% |
| Economy / Detain (3 to 4 working days)           | 5 kg                 | 400 (all over Pakistan)               | 80              | 15%  | 16% |
| Overland / Logistic (5 to 6 working days)        | 10 kg                | 500 (all over Pakistan)               | 50              | 15%  | 16% |

Also on that page: the **origin city** (Sahiwal: its customers get the local prices; every other city
the other prices), the **default weight** (500 g a piece, for a product without a weight) and the
**free-delivery amount** (₨4,000: from it the customer pays nothing and the shop pays the courier; 0
turns it off). An "Example" works out a weight to a city with the rates on the page, saved or not.

The database checks the card (`courier_rate_card_valid`): three services, 1 to 10 slabs with their
limits ascending, prices 0 to ₨100,000 with at most 2 decimals, percentages 0 to 100. The admin page
and `PUT /api/admin/delivery-charges` give a message per field first (`lib/courier-rate-card.ts`).
`save_delivery_charges` saves the card, the origin city, the default weight and the free-delivery
amount together and checks the admin's right again (`admin_can_manage_delivery`).

## The charge

Server only (`lib/server/courier-tariff.ts`, the one place the formula is written; tests in
`lib/server/__tests__/courier-tariff.test.ts`):

```
weight = Σ (unit weight × quantity)            each line's catalog weight in grams (a product without
                                               one: the default weight per piece)
base   = the price of the first slab whose limit the weight doesn't exceed; above the last slab,
         last slab price + ceil((weight − last limit) / step) × step price
fuel   = base × fuel %
GST    = (base + fuel) × GST %
total  = base + fuel + GST                     to the paisa (half up), lib/money.ts percentOf
```

All three services are priced; the **lowest total** is charged, the faster service on a tie. Example: 3
kg within Sahiwal: Express 120 + 2 × 60 = 240 base, ₨320.16; Economy ₨533.60; Overland ₨667 → ₨320.16.
Only the order's total is rounded to a whole rupee (`lib/bill.ts`, "Rounding adjustment").

A unit's weight (`lib/server/backend/pricing.ts`): single pieces and bulk the variant's weight per
piece; a pack its own pack weight, else its pieces' weight. A product with sizes has them per size.

`POST /cart/quote {items, deliveryType?, city?}` answers `deliveryCharges` (null until a listed city; 0
for a pickup or from the free-delivery amount), the rounded `total` and `delivery {status, city, free,
message}`; never the service, the weight or a time. Order create prices the same way, refuses a sent
`deliveryCharges` that differs ("The delivery charge to Lahore is now ₨…"), and stores what the charge
came from (`20261125000003`): `delivery_type`, `delivery_service`, `delivery_weight_grams`,
`delivery_quote` (the city, local or not, every service's base, fuel, GST and total, the rate card
used: later rate changes never alter an order), `delivery_charge_calculated` and
`delivery_charge_source` (`calculated` | `manual`).

## Staff and the charge

On the admin's order page (`order.update`):

- **Set the charge myself**: any amount, 0 for free delivery (`POST /orders/:id/delivery-charge
{deliveryCharges}`); the order records who and when (`delivery_charge_set_by` / `_at`) and keeps the
  calculated amount. **Use the calculated charge** goes back (`{useCalculated: true}`).
- **Change delivery or pickup**: to a pickup (no charge), or to a delivery to a city and address
  (`PUT /orders/:id/delivery`): the charge is calculated again with today's rates for the order's weight.
- Both are refused for orders paid online, delivered, cancelled or booked with the courier (the
  courier collects the booked amount: cancel the booking first). The bill is worked out again each time.
- The manual order page offers Delivery or Pickup, the City and address, and "Set the delivery charge
  myself" for staff who may change orders.
- The courier card is filled with the order's weight, the courier's city of the same name and the
  service the order was charged for; pickup orders are never booked. With automatic booking on, a
  delivery order is booked with Leopards as it is placed (`docs/COURIER.md`).

## Products without a weight

The product form has "Weight per piece" (g or kg, stored in grams) and, for packs, "Weight of one pack";
per size for a product with sizes; the workbook has `Weight (g)` and `Pack Weight (g)`. The admin's
product list flags products missing a weight ("No weight", a count above the list and a filter);
delivery counts the default weight for them meanwhile.

## Orders placed before courier delivery

They keep everything as placed: their fixed or distance charge, pin, zone, urgent option and "to be
confirmed" state. Their pins still open in Google Maps from the order page and the rider message, and
staff set a pending charge as before. Saved addresses from before have no city: the checkout asks for
it and saves it with the order (`PATCH /addresses/:id`).

## Guest checkout

`/checkout` without a session shows the same page in guest mode ("No account needed. Have one? Log
in"). With a session nothing changed.

- **Fields:** full name (2–100), Pakistani mobile (`0300 1234567`, `+92 300 1234567`, `92…`, `0092…`,
  stored as `03XXXXXXXXX`), email (optional); for a delivery the city and the address (10–500, "House #,
  street, area and a nearby landmark"); cash on delivery. The page and the server use the same rules:
  `lib/guest-checkout.ts`, `lib/phone.ts`.
- **The request:** `POST /orders` with no session and `guest: true` (a JSON boolean). Without the
  flag, no session is still a 401, so a customer whose session expired isn't silently turned into a
  guest. Items and delivery are priced like any order and stock is taken by the same `create_order`.
  No user account is created: the order has `user_id` null and its shipping-address row holds the
  guest's details (no street address for a pickup).
- **The answer:** `201 {orderId, guestToken}` (a customer still gets `{orderId}` only).
- **The confirmation link:** `/order-confirmation/<id>#t=<token>`. The token is 32 random bytes;
  only its SHA-256 is stored (`orders.guest_token_hash`, `lib/server/backend/guest-token.ts`). A URL
  fragment never reaches a server, a Referer or a log. The page sends the token in the body of
  `POST /api/orders/:id/guest`; the backend answers only for an order without a user whose hash
  matches (constant-time), and every failure is the same 404.
- **Remembered details:** after a successful order the guest's details (the city too) are kept in this
  browser (`lib/client/guest-details.ts`), with "Not you? Clear saved details".
- **Abuse limits** (`app/api/orders/route.ts`, `lib/server/rate-limit.ts`): 10 guest orders an hour
  per IP, on top of the 30 per hour for all orders, and 5 placed orders a day per phone number. The
  phone count is checked before the order and counted only after it is placed, so failed attempts
  can't use up someone else's number.
- **Admin:** "Guest" and "Pickup" pills in the order list; the order page shows the guest's details,
  the delivery address and city or the pickup, and the courier charge's breakdown. Only guest orders
  get `guest: true` in the order JSON, and only orders placed since courier delivery `deliveryType`.

## Database

- `20261125000001_product_weights.sql`: `weight_grams` and `pack_weight_grams` on products and sizes,
  the pricing views made again with them and `weight_missing`, the product form's and the workbook's
  saves.
- `20261125000002_courier_rate_card.sql`: the rate card, the origin city and the default weight on
  `store_settings`, the card's check, and `save_delivery_charges`.
- `20261125000003_order_delivery_type.sql`: the orders' delivery columns, `shipping_addresses.address`
  nullable (pickup), `user_addresses.city`, `create_order` and the delivered-order guard.

Earlier: `20261007000001_distance_delivery.sql`, `20261007000002_guest_orders.sql`,
`20261008000001_delivery_modes.sql`, `20261115000005` (urgent, saved addresses), `20261117000002`
(radius). Their columns stay for older orders; the code no longer reads the fixed or distance settings.
Rollbacks: `supabase/rollbacks/20261125000001…3.down.sql`.

## Tests

- Jest: `lib/server/__tests__/courier-tariff.test.ts` (slab boundaries at 250/251/500/501/1000/1001 g,
  3 kg, 5 kg / 5.001 kg, 10 kg / 10.5 kg, local and other cities, the cheapest, a tie, rounding, the
  default weight, changed rates), `lib/server/backend/__tests__/delivery.test.ts`,
  `lib/__tests__/courier-rate-card.test.ts`, `delivery-cities.test.ts`, `weight.test.ts`,
  `delivery-type.test.ts`, `guest-checkout.test.ts`; pricing weights in `pricing.test.ts`, the workbook's
  in `product-sheet.test.ts`, the form's in `lib/client/__tests__/product-form.test.ts`.
- pgTAP: `product_weights.test.sql`, `courier_rate_card.test.sql` (the contract's values, the check,
  who may save), `order_delivery_type.test.sql`; `guest_orders.test.sql`.
- Playwright: `e2e/delivery-charges.spec.ts` (an admin edits a rate and a product weight and the
  checkout charge follows; city and address required; a 3 kg order within Sahiwal goes by Express;
  staff's own charge and type changes; pickup; a saved address without a city; the product list's
  warning; the rate card's rights and checks) and `e2e/guest-checkout.spec.ts`. Specs built on the old
  fixed ₨89 put a one-slab card in place (`flatRateCard` in `e2e/support.ts`).
- Parity: F-20 (`scripts/parity/scenarios/orders.ts`).
