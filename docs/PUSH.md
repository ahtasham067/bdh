# Push notifications (the mobile app)

The customer app (iOS and Android) registers its Expo push token with the site, and the shop's order
updates reach the phone through the **Expo Push Service** (`expo-server-sdk`, which wraps Firebase Cloud
Messaging and Apple's push service). Milestone M0d of the app's plan; the code is `lib/server/push.ts`
(the sender), `lib/server/backend/controllers/push.ts` (the endpoints) and migration
`20261204000001_push_notifications`.

Only these order updates are pushed: no marketing, and no quiet hours (the customer is waiting).

## What is pushed, and when

| Event               | Text                                                     | Sent when                                                                                                                 |
| ------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Placed              | `Order #123 placed. Total ₨1,250 (cash on delivery).`    | A customer's or guest's cash-on-delivery order is placed (not staff's phone orders)                                       |
| Placed (online)     | `Order #123 placed. Total ₨1,250 (paid online).`         | An online order is paid (PayFast's notice or the return page), followed by Confirmed                                      |
| Confirmed           | `Order #123 is confirmed.`                               | The order turns Approved: staff, the customer's WhatsApp Confirm, or the online payment                                   |
| On the way          | `Order #123 is on the way. Tracking number LE123456789.` | The order turns On the way: staff, or the courier reporting the pickup; the number once the order is booked with Leopards |
| Delivered           | `Order #123 was delivered. Thank you!`                   | The order turns Delivered: staff, or the courier reporting the delivery                                                   |
| Delivery charge set | `Delivery for order #123 is ₨150. Total ₨1,400.`         | Staff set the order's delivery charge on its page (an amount, or back to the calculated one)                              |

Booking with the courier alone pushes nothing (the order is still Approved until Leopards picks it up).

Each push carries `data: { orderId, url }`: `/orders/<id>` for a customer's order,
`/order-confirmation/<id>` for a guest's. Nothing personal beyond the order number and amounts.

**How phones show them** (`pushMessage` in `lib/server/push.ts`; the app must match):

| Field       | Value           | What it does                                                                                     |
| ----------- | --------------- | ------------------------------------------------------------------------------------------------ |
| `channelId` | `order-updates` | Android channel; the app creates it as "Order updates", importance high, before asking to notify |
| `priority`  | `high`          | Delivered at once, also to a phone in Doze                                                       |
| `sound`     | `default`       | The phone's notification sound                                                                   |
| `tag`       | `order-<id>`    | Android: one notification per order; a later event replaces the earlier one                      |
| `threadId`  | `order-<id>`    | iOS: the order's notifications grouped together                                                  |

No `title` (the text is the whole notification) and no `badge`.

**Once per phone.** Each order event goes to a phone once (`push_messages`, unique on order, device and
event), however often its trigger runs: moving an order back and forth, a second WhatsApp tap, a
corrected delivery charge. A later correction of the charge is not pushed again.

**Who gets them.** A customer's order goes to the phones logged in as that customer. A guest order goes
to the phones that subscribed to it with its guest token (`guestOrders` in the registration); the app
subscribes once the order is placed, so a guest's own "placed" push usually goes out before the phone
is subscribed, and the guest hears from "confirmed" on.

## The endpoints (the app's contract: `bdh-app/openapi/openapi.yaml`)

- `POST /api/push/devices` `{ token, platform, appVersion?, guestOrders? }`: registers or refreshes the
  phone (one row per token). With the customer's bearer token the phone follows that customer's orders (a
  new login moves it); without one, nobody's. A bad or expired bearer token is a 401. Each of up to 20
  `guestOrders` (`{ orderId, guestToken }`) is followed only when its guest token matches. Answers
  `{ registered: true, orders: <guest orders linked> }`; a bad token, platform, version or list is a 422
  with the reasons.
- `DELETE /api/push/devices/{token}`: the token URL-encoded (`ExponentPushToken[…]` holds brackets). The
  phone stops getting pushes (logout, or notifications turned off in the app). Always 200.
- Both are counted per address: 60 an hour (`RATE_RULES.pushDevicesIp`).

Closing an account (`DELETE /api/account`) removes its phones too (`close_customer_account`).

## Receipts

Expo answers each send with a ticket, and about 15 minutes later its receipt says whether the phone got
it. `/api/cron/push-receipts` reads the receipts of pushes sent at least 15 minutes earlier: delivered,
or why not (`push_messages.status`, `error`). A phone Expo reports as **DeviceNotRegistered** (the app
was removed, or its token changed), on the ticket or the receipt, is deleted with its subscriptions.

It runs every 30 minutes from Supabase `pg_cron` + `pg_net` (`run_push_receipts`, migration
`20261204000002`; the same Vault secrets as the courier sync, `bdh_site_url` and `bdh_cron_secret`,
docs/COURIER.md) and daily from Vercel Cron (`vercel.json`), with `CRON_SECRET`.

## The settings (server-only; Vercel → Environment Variables, Production)

| Variable            | Where it comes from                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_ACCESS_TOKEN` | expo.dev → the account → Access tokens → Create token (a robot user's token with push permission). Needed for sending: unset, nothing is sent |
| `PUSH_API_BASE`     | The test stack only (the push mock); refused on Vercel production                                                                             |

Without `EXPO_ACCESS_TOKEN` nothing is sent, the server log says so once, and `GET /api/app/config`
answers `flags.push: false`, so the app doesn't ask for the permission. With it, `flags.push` is true.

The app's own push keys (APNs key, FCM v1 service account) are in EAS credentials, not on the website.

## Logs and privacy

Push tokens are never logged whole: `ExponentPushToken[abcd…]` (`maskedPushToken`), and Expo's error
messages are stored and logged with tokens masked. The tables are server-only (row level security, no
grants to the browser roles).

## Testing

The test stack mocks the Expo Push Service (`scripts/parity/lib/mock-routes.ts`: sends and receipts; a
token holding `Unregistered` gets a DeviceNotRegistered receipt). The control server answers
`GET /push` (what the mock received), `GET /push/devices` (the phones registered) and
`POST /push/overdue` (pushes made old enough for their receipts). `e2e/push.spec.ts` covers
registration, the five events once each, guests, the courier's moves, WhatsApp Confirm, receipts and
unsubscribing; `lib/server/__tests__/push.test.ts` the sender with a fake Expo client.
