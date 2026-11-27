# Courier booking (Leopards-ready)

Staff book an order with the courier from the admin's order page, print a label, and follow the parcel; the customer sees the courier, the consignment number (CN) and where the parcel is on their order. Everything works today against a **mock courier**. The **Leopards adapter's wire calls are not written yet**: Leopards gives its API document to merchants with their account, and the calls are written from that document, never guessed.

## How it works

- **Switch.** Booking is on when a provider is configured (`lib/server/courier/index.ts`):
  - Leopards: `LEOPARDS_API_KEY`, `LEOPARDS_API_PASSWORD` and `LEOPARDS_ENV` (`staging` or `production`), all three. Until the adapter is finished, every Leopards call answers "Leopards isn't connected to the site yet. Book this parcel on the Leopards merchant portal for now."
  - Mock: `COURIER_PROVIDER=mock` (the test stack, local work). Refused on Vercel production (`VERCEL_ENV=production`).
  - Neither: the order page's Courier card says courier booking isn't set up.
- **Who.** Staff allowed `order.update` (super admin, admin, sub-users with the Orders section). The stock manager and other sub-users get 403 on every courier endpoint.
- **When an order can be booked** (`lib/server/backend/courier-rules.ts`): not delivered or cancelled; a delivery, not a pickup ("This order is collected from the shop…"); its delivery charge is set (an older order outside the delivery area waits for the shop's charge); an online order only once paid. Once booked, the order's delivery charge and type are locked until the booking is cancelled (the courier collects the booked amount).
- **The cash to collect** is the order's `total`, or 0 when paid online. It is never taken from the request.
- **One active booking per order.** The booking is claimed in the database first (`shipments` row with status `booking`; a partial unique index allows one `booking` or `booked` row per order), then the courier is called. Success: `booked` with the CN. Failure: `failed` with the courier's message, and the order can be booked again. A second click or a second admin at the same time gets "This order is already booked with the courier."
- **Cancel** only before pickup (the courier refuses after). A cancelled booking frees the order for a new one.
- **Tracking.** "Refresh" on the order page asks the courier now. Vercel Cron calls `/api/cron/courier-sync` daily at 04:00 UTC (`vercel.json`, with `CRON_SECRET`, shared with the payments cron in `lib/server/cron-auth.ts`). It refreshes up to 50 booked, undelivered parcels, the longest unchecked first; a failure is counted on the shipment (`sync_failures`, `error`) and tried again next run.
- **Cities and weight.** The booking form lists the courier's own cities (its ids are what a booking needs), cached in `courier_cities` for a week, and starts on the one named like the customer's city (chosen at checkout). The weight starts at the order's weight (its products' weights, the default weight for those without, as delivery was priced: `docs/DELIVERY_AND_GUEST_CHECKOUT.md`); staff can change both and type the number of parcels.
- **Label.** `/admin/orders/:id/label` prints an A6 label: CN, order number, consignee, courier city, cash to collect, weight, parcels, instructions. When the courier returns its own slip link (https only), the page links it too.
- **Customer.** `shipment { courier, trackingNumber, status, events }` is added to the order JSON only once booked (older and unbooked orders keep the Rails shape). The order confirmation page shows "Your parcel"; My orders shows one line.

## Pieces

| Where                                                                                                | What                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `supabase/migrations/20261117000004_courier_shipments.sql`                                           | `shipments`, `courier_cities` (RLS, no grants; server only)                                                                                                                                                                                                                             |
| `lib/server/courier/types.ts`                                                                        | `CourierProvider` (`cities`, `book`, `track`, `cancel`, `tariff`) and `CourierError` kinds: `invalid_city`, `auth`, `timeout`, `duplicate`, `refused`, `not_connected`, `not_cancellable`                                                                                               |
| `lib/server/courier/leopards.ts`                                                                     | Leopards config from the env; operations to be written from the document                                                                                                                                                                                                                |
| `lib/server/courier/mock.ts`                                                                         | The mock: city `999` unknown, over 30 kg refused, `[duplicate]` in the instructions is a duplicate, each refresh moves a parcel one step (Booked, Picked up, In transit, Out for delivery, Delivered), cancel only before pickup, tariff ₨150 first kg + ₨80 each next + 1% of the cash |
| `lib/server/backend/controllers/courier.ts`                                                          | `GET /orders/:id/shipment`, `POST /orders/:id/shipment`, `…/refresh`, `…/cancel`, `…/tariff`, `GET /courier/cities`, `POST /courier/sync` (cron secret)                                                                                                                                 |
| `app/api/admin/orders/[id]/shipment/**`, `app/api/admin/courier/cities`, `app/api/cron/courier-sync` | Thin route handlers                                                                                                                                                                                                                                                                     |
| `components/admin/courier-card.tsx`, `app/admin/orders/[id]/label/page.tsx`                          | The order page's card and the label                                                                                                                                                                                                                                                     |
| `components/ink/parcel-tracking.tsx`                                                                 | The customer's view                                                                                                                                                                                                                                                                     |

Tests: `lib/server/backend/__tests__/courier-rules.test.ts` (Jest), `supabase/tests/database/courier_shipments.test.sql` (pgTAP), `e2e/courier.spec.ts` (Playwright on the mock).

## Finishing the Leopards adapter

Needed from the owner: the Leopards merchant account, its API key and password (Leopards merchant portal), and **Leopards' API document (PDF)**. The document must answer:

1. Base URLs for staging and production, and how the key and password are sent.
2. The city list call: the ids a booking takes, and the name field.
3. Booking: required fields (consignee name, phone, address, city id, weight unit, pieces, COD amount, reference, instructions, shipper details), and what comes back (CN, slip link).
4. Tracking by CN: the status names, the event list and its time format, and which status means delivered.
5. Cancelling: the call, and the statuses after which it is refused.
6. Tariff: whether there is a call, and its inputs.
7. Errors: how invalid city, bad credentials, duplicate reference and refusals are reported, and rate limits.
8. Whether Leopards can call us back with status changes (a webhook), or tracking must be polled.

Then: write each `LeopardsProvider` method from the document, map its errors to `CourierError` kinds (the admin reads the message as it is, so keep it plain: no "API", "token" or JSON in it), add Jest tests with recorded responses, and try it with `LEOPARDS_ENV=staging` before production. No other file changes: the controller, card, label and cron already go through `CourierProvider`.

## Setting it live

1. Owner: Leopards account, key and password, and the API document.
2. Adapter finished and tested on staging (above).
3. Vercel Production: `LEOPARDS_API_KEY`, `LEOPARDS_API_PASSWORD`, `LEOPARDS_ENV=production`; `CRON_SECRET` is already used by the payments cron. Never set `COURIER_PROVIDER` there.
4. The migration is applied by the deploy workflow when merged to `main`.
