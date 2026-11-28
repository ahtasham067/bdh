# Courier booking (Leopards)

Staff book an order with Leopards from the admin's order page, or the site books every delivery order automatically as it is placed; then they print a label and follow the parcel, and the customer sees the courier, the consignment number (CN) and where the parcel is on their order. The Leopards adapter is written from Leopards' **eCom Merchant API document v2.0** (`eCom-Merchant-APIs-V2.pdf`) and nothing else; the test stack books with a **mock courier** that checks bookings the same way.

## How it works

- **Switch.** Booking is on when a provider is configured (`lib/server/courier/index.ts`):
  - Leopards: `LEOPARDS_API_KEY`, `LEOPARDS_API_PASSWORD` and `LEOPARDS_ENV` (`staging` or `production`), all three.
  - Mock: `COURIER_PROVIDER=mock` (the test stack, local work). Refused on Vercel production (`VERCEL_ENV=production`).
  - Neither: the order page's Courier card says courier booking isn't set up.
- **Who.** Staff allowed `order.update` (super admin, admin, sub-users with the Orders section) book, retry, refresh and cancel. The stock manager and other sub-users get 403 on every courier endpoint. The automatic booking's switch and Leopards' service names: `delivery.update` (Store → Delivery charges).
- **When an order can be booked** (`lib/server/backend/courier-rules.ts`): not delivered or cancelled; a delivery, not a pickup ("This order is collected from the shop…"); its delivery charge is set (an older order outside the delivery area waits for the shop's charge); an online order only once paid. Once booked, the order's delivery charge and type are locked until the booking is cancelled (the courier collects the booked amount).
- **What is sent** (`planBooking` in `lib/server/backend/courier-booking.ts`):
  - the customer's name, phone and address (with the city), their email when they gave one (a closed account's placeholder never);
  - the courier city: the courier's city named like the order's city (its name or one of our aliases for it, case and dots aside), exactly one, among those Leopards delivers to; none or several: **needs attention**, never a guess;
  - the origin: the courier's city named like the shop's city (Store → Delivery charges, Sahiwal), among those Leopards collects from;
  - the shop as the sender: Outlet 1's name, phone, email and address (`lib/store-contact.ts`);
  - the cash to collect: the order's `total` (whole rupees, delivery included), 0 when paid online; never from the request;
  - the weight: the order's `delivery_weight_grams` (as delivery was priced); 1 parcel;
  - the reference: `BDH-<order id>`;
  - the instructions: the order's own (250 characters), else "Order BDH-<id>" (Leopards requires some);
  - the shipment type: Leopards' name for the service the order was charged for (Express, Economy, Overland), from Store → Delivery charges → Leopards booking. Leopards' document names only `overnight` (its default), so Express starts as `overnight` and Economy and Overland start blank: a blank name, or one Leopards doesn't list for the city, is **needs attention**. Orders from before courier services send none (Leopards' default).
- **Never two bookings for one order.** The booking is claimed in the database first (`shipments` row `booking`; a partial unique index allows one `booking` or `booked` row per order), then the courier is called: a double click, a second admin or the cron at the same moment gets "This order is already booked with the courier." And once an order has been tried before, Leopards is asked first for a booking under its reference (`getShipmentDetailsByOrderID`): one it holds (not one cancelled here, nor one booked before the order was placed: an order id used again after a database restore) is adopted instead of booking again. So an answer lost to a timeout, or a server stopped mid-call (a `booking` row older than 5 minutes is released as failed), never books twice.
- **Automatic booking** (Store → Delivery charges → **Book with Leopards automatically when an order is placed**, off by default; `store_settings.courier_auto_book`, 20261128000001). Every delivery order (a customer's, a guest's, staff's) is booked right after it is saved, in `after()` (`app/api/orders/route.ts`); an order paid online once PayFast confirms it (`lib/server/payments/http.ts`). It never blocks or fails the order: every outcome is saved on the order's shipment and logged by order id and kind only.
  - **Tried again by itself:** a timeout or Leopards down (`timeout`, `unavailable`) gets a retry time; the daily cron tries it again, up to **3 tries in all** (`MAX_AUTO_ATTEMPTS`), asking Leopards first. Turning the switch off stops the retries.
  - **Needs attention:** anything a person must fix (the city, a service name, Leopards refusing the details, the key or password) waits for staff. The order page shows why.
  - Off: staff book each order from its page, as before.
- **On the order page** (`components/admin/courier-card.tsx`): **Book now** (city from Leopards' list, weight, parcels, service, instructions) and, after a failure, **Retry** (the order planned again, a fixed setting counts; the earlier try's city, weight, parcels and instructions kept). Both always work, whatever the switch. A booked parcel shows "Booked automatically" when it was, the service and Leopards' name for it.
- **Cancel** only before pickup (Leopards refuses after). A cancelled booking frees the order for a new one.
- **Tracking.** "Refresh" on the order page asks Leopards now. Vercel Cron calls `/api/cron/courier-sync` daily at 04:00 UTC (`vercel.json`, with `CRON_SECRET`, shared with the payments cron in `lib/server/cron-auth.ts`): it retries the automatic bookings due, then refreshes up to 50 booked, undelivered parcels, the longest unchecked first; a failure is counted on the shipment (`sync_failures`, `error`) and tried again next run. Delivered means Leopards' status `Delivered` (push code `DV`), not "Delivered to Warehouse/Vendor".
- **Cities.** Leopards' city list (`getAllCities`: id, name, whether it takes parcels from / to the city, the shipment types there) is cached in `courier_cities` for a week. The booking form lists the cities Leopards delivers to and starts on the order's own.
- **Label.** `/admin/orders/:id/label` prints an A6 label: CN, order number, consignee, courier city, cash to collect, weight, parcels, instructions. When Leopards returns its slip link (https only), the page links it too.
- **Customer.** `shipment { courier, trackingNumber, status, events }` is added to the order JSON only once booked (older and unbooked orders keep the Rails shape). The order confirmation page shows "Your parcel"; My orders shows one line. Unchanged by automatic booking.
- **Errors and privacy.** Leopards' own error text is shown to staff with anything like a phone number or an email taken out (`cleanLeopardsError`); logs carry the order id, the outcome's kind and the CN only. The key and password travel only in the request body (every call is a POST of JSON), never in a URL or a log. Every call has a timeout (15 s booking, 10 s the others).

## The Leopards calls (document v2.0)

Base: staging `https://merchantapistaging.leopardscourier.com/api/`, production `https://merchantapi.leopardscourier.com/api/`; each call `<base><method>/format/json/`, `api_key` and `api_password` in the JSON body; `status` 1 (or "1") means it worked, else `error` says why.

| Call                          | Sent                                                                                                                                                                                                                                                                                                                                                         | Read                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `getAllCities`                | nothing more                                                                                                                                                                                                                                                                                                                                                 | `city_list[{id, name, shipment_type[], allow_as_origin, allow_as_destination}]`                           |
| `bookPacket`                  | `booked_packet_weight` (g), `booked_packet_no_piece`, `booked_packet_collect_amount`, `booked_packet_order_id`, `origin_city`, `destination_city` (ids), `shipment_name_eng` / `_email` / `_phone` / `_address`, `consignment_name_eng` / `_phone` / `_address` (`_email` when given), `special_instructions`, `shipment_type` (left out: Leopards' default) | `track_number`, `slip_link`                                                                               |
| `getShipmentDetailsByOrderID` | `shipment_order_id: ["BDH-<id>"]`                                                                                                                                                                                                                                                                                                                            | `data[{track_number, booked_packet_order_id, booked_packet_status}]`; "no record" read as none            |
| `trackBookedPacket`           | `track_numbers`                                                                                                                                                                                                                                                                                                                                              | `packet_list[{booked_packet_status, activity_date, "Tracking Detail"[{Staus, "Activity Date", Reason}]}]` |
| `cancelBookedPackets`         | `cn_numbers`                                                                                                                                                                                                                                                                                                                                                 | `status`, else `error {cn: message}`                                                                      |

Not used: the tariff call (it takes a shipment type **id** the document never lists; the order already holds the rate card's charge, so the card offers no estimate for Leopards), batch booking, load sheets, and the push API (Leopards posts status changes to a URL we give them, with headers we name: a later change, once Leopards confirms the details).

### Unclear in the documents (ask Leopards)

1. The shipment type names (or ids) for Express / Overnight, Economy / Detain and Overland / Logistic: only `overnight` is named.
2. Rate limits, and how long a call may take: neither is stated.
3. The cash amount's unit (rupees assumed), maximum, and whether 0 is allowed (an order paid online).
4. The phone format expected (`03XXXXXXXXX` is sent).
5. Whether `special_instructions` is required on a single booking (the batch errors say so; it is always sent).
6. What `shipment_id` is.
7. The CN format ("10 digits" vs `XXYYYYYYYY` vs `KI000000001`).
8. Types and spellings vary (`status` 1 or "1"; `error` 0, "0", "null" or an object; `Staus`, `Reciever Name`): read loosely.
9. Tracking gives statuses as words, push as codes; no mapping between them (which words mean returned).
10. Whether Leopards refuses a second booking with the same `booked_packet_order_id`.
11. What `getShipmentDetailsByOrderID` answers when nothing is booked for an id (an error mentioning "not found" / "no record" is read as none; any other error stops the booking).
12. Which statuses can still be cancelled.
13. How to get staging keys, and whether a staging booking reaches a real rider.
14. Push: the headers, the addresses it comes from, retries, any signature.
15. Weight limits (the site sends 1 g to 100 kg).
16. Whether `Activity Date` carries a time (a date alone is kept without a time).

## Pieces

| Where                                                                                                                        | What                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `supabase/migrations/20261117000004_courier_shipments.sql`, `20261128000001_courier_auto_booking.sql`                        | `shipments`, `courier_cities` (RLS, no grants; server only); the switch, the shipment type names, a shipment's `auto`, `attempts`, `retry_at`, `service`, `shipment_type`; `save_courier_booking_settings`         |
| `lib/server/courier/types.ts`                                                                                                | `CourierProvider` (`cities`, `book`, `findByReference`, `track`, `cancel`, optional `tariff`) and `CourierError` kinds                                                                                             |
| `lib/server/courier/leopards.ts`                                                                                             | The Leopards calls above                                                                                                                                                                                           |
| `lib/server/courier/mock.ts`                                                                                                 | The mock: city `999` unknown, over 30 kg refused, `[duplicate]`, `[timeout]` (booked, answer lost) and `[unavailable]` (down once) in the instructions; each refresh moves a parcel one step; cancel before pickup |
| `lib/server/backend/courier-booking.ts`, `courier-store.ts`                                                                  | Planning, the one booking path, automatic booking and retries; the database side                                                                                                                                   |
| `lib/server/backend/controllers/courier.ts`                                                                                  | `GET /orders/:id/shipment`, `POST /orders/:id/shipment`, `…/retry`, `…/refresh`, `…/cancel`, `…/tariff`, `GET /courier/cities`, `GET/PUT /courier/settings`, `POST /courier/sync` (cron secret)                    |
| `app/api/admin/orders/[id]/shipment/**`, `app/api/admin/courier/**`, `app/api/cron/courier-sync`                             | Thin route handlers                                                                                                                                                                                                |
| `components/admin/courier-card.tsx`, `components/admin/courier-booking-settings.tsx`, `app/admin/orders/[id]/label/page.tsx` | The order page's card, the Delivery charges page's Leopards booking section, the label                                                                                                                             |
| `components/ink/parcel-tracking.tsx`                                                                                         | The customer's view                                                                                                                                                                                                |

Tests: `lib/server/courier/__tests__/leopards.test.ts` (the calls, `fetch` stubbed), `lib/server/backend/__tests__/courier-booking.test.ts` (the mock and an in-memory table), `courier-rules.test.ts`, `lib/__tests__/courier-settings.test.ts` (Jest); `supabase/tests/database/courier_shipments.test.sql`, `courier_auto_booking.test.sql` (pgTAP); `e2e/courier.spec.ts`, `e2e/courier-auto.spec.ts` (Playwright on the mock).

## One real test booking (staging)

Never on production data: a local stack with local Supabase.

1. Ask Leopards for staging keys, and whether a staging booking reaches a rider.
2. In `.env.local` (never committed): `LEOPARDS_API_KEY=…`, `LEOPARDS_API_PASSWORD=…`, `LEOPARDS_ENV=staging`, and no `COURIER_PROVIDER`.
3. `supabase start`, `npm run db:reset`, `npm run dev`. Leave automatic booking **off**.
4. Place one delivery order to a big city (Lahore) at `http://localhost:3000/checkout`.
5. Admin → that order: the Courier card loads Leopards' city list (the first call: wrong keys show here). Check the city, weight and service, **Book now**. The card shows the CN.
6. Look the CN up on Leopards' staging portal; **Refresh** reads its tracking.
7. **Cancel booking** on the same card (before pickup). Then stop the dev server and empty the three variables.

## Setting it live

1. Owner: Leopards account, key and password (portal → API settings → API management), and the names of the shipment types for Express, Economy and Overland.
2. Tested on staging (above).
3. Vercel Production: `LEOPARDS_API_KEY`, `LEOPARDS_API_PASSWORD`, `LEOPARDS_ENV=production`; `CRON_SECRET` is already used by the payments cron. Never set `COURIER_PROVIDER` there.
4. The migrations are applied by the deploy workflow when merged to `main`.
5. Admin → Store → Delivery charges → Leopards booking: the three names, then the switch when wanted.
