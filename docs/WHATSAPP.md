# WhatsApp order confirmation

After a customer's or a guest's order, the site sends an approved WhatsApp template to the order's
phone with one **Confirm** button (`lib/server/whatsapp.ts`; milestone M0e of the app's plan, before
which a Cancel button marked the order for a call). Confirm turns the pending order Approved; an order
nobody confirms stays Pending for staff to call. Staff's phone orders get nothing. An
order placed outside the delivery area (its delivery charge to be confirmed) gets its message once
staff set the charge on its page, so the customer confirms the final bill.

Operating it day to day (refusals by Meta's error code, resending): section 39 of
`docs/PRODUCTION_DEPLOYMENT_GUIDE.md`. This page is the set-up.

## The template

Create it in WhatsApp Manager → Message templates, exactly like this:

|               |                                                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Name          | `order_confirmation_v2` (the code's default; leave `WHATSAPP_TEMPLATE_NAME` unset)                                                                                       |
| Category      | Utility                                                                                                                                                                  |
| Language      | English (`en`; set `WHATSAPP_TEMPLATE_LANG` to the code WhatsApp Manager shows)                                                                                          |
| Body          | `Assalam o Alaikum {{1}}, thank you for your order {{2}} at Bharawan Di Hatti. Delivery: {{3}}. Total to pay: {{4}}. Please tap Confirm and we'll get your order ready.` |
| Sample values | `{{1}}` Ali, `{{2}}` #1024, `{{3}}` ₨150 (or Free, or Pickup from our shop), `{{4}}` ₨1,250                                                                              |
| Buttons       | One quick reply: **Confirm**                                                                                                                                             |

The wording may change; the shape may not: four positional body variables in that order (name,
order number, delivery charge, total) and one quick reply, Confirm. A template with another shape is
refused by Meta when the site sends this one (error 132000 or 132012, shown on the order page).

The older template, `order_confirmation` (Confirm and Cancel), is what the code before M0e sends: keep it
approved until a week after the switch, so a rollback still sends. A Cancel tap on a message sent with
it is ignored from the switch on (no reply, the order stays Pending). The switch-over, step by step:
section 39 of `docs/PRODUCTION_DEPLOYMENT_GUIDE.md`.

## The tracking number template

Once Leopards books an order (docs/COURIER.md, "Tracking"), the customer gets its tracking number from
the same number. Utility templates go out outside the 24-hour window too. Create it in WhatsApp Manager
→ Message templates and submit it for approval:

|               |                                                                                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Name          | `order_tracking` (or set `WHATSAPP_TRACKING_TEMPLATE_NAME`)                                                                                                  |
| Category      | Utility                                                                                                                                                      |
| Language      | The same as the confirmation's (`WHATSAPP_TEMPLATE_LANG`, e.g. English `en`)                                                                                 |
| Body          | `Hi {{1}}, your Bharawan Di Hatti order #{{2}} is on its way with Leopards Courier. Tracking number: {{3}}. Tap below to follow your parcel.`                |
| Sample values | `{{1}}` Ali, `{{2}}` 1024, `{{3}}` LE123456789                                                                                                               |
| Button        | Call to action → **Visit website**, text **Track your parcel**, URL type **Dynamic**: `https://www.bharawandihatti.com/track?cn={{1}}`, sample `LE123456789` |

The shape may not change: three body variables in that order (name, order number, tracking number) and
one website button whose address ends with the tracking number. Admin Settings → WhatsApp confirmations
checks it once `WHATSAPP_BUSINESS_ACCOUNT_ID` is set. Each message is logged on the order (sent,
delivered, read, or failed with Meta's reason); the order page's Courier card shows it and has
**Resend WhatsApp**.

## The settings (server-only; Vercel → Environment Variables)

| Variable                                           | Where it comes from                                                                                                                                                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WHATSAPP_TOKEN`                                   | Meta Business Suite → Business settings → System users → a system user with the WhatsApp app assigned → Generate token (permanent; permissions `whatsapp_business_messaging`, `whatsapp_business_management`) |
| `WHATSAPP_PHONE_NUMBER_ID`                         | developers.facebook.com → your app → WhatsApp → API Setup → the number's **Phone number ID** (not the phone number)                                                                                           |
| `WHATSAPP_APP_SECRET`                              | the app → App settings → Basic → App secret                                                                                                                                                                   |
| `WHATSAPP_VERIFY_TOKEN`                            | any long random string you choose; enter the same in the app's webhook set-up                                                                                                                                 |
| `WHATSAPP_BUSINESS_ACCOUNT_ID`                     | optional; WhatsApp Manager → the account's ID. Lets admin Settings check the template                                                                                                                         |
| `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG` | the template above                                                                                                                                                                                            |

Webhook (the app → WhatsApp → Configuration): callback `https://www.bharawandihatti.com/api/whatsapp/webhook`,
the verify token above, and subscribe to **messages**.

**Check it:** Admin → Store → Settings → **WhatsApp confirmations** (`GET /api/admin/whatsapp/health`)
lists the missing settings by name, the number as Meta sees it (it must be `CONNECTED`), and, with
`WHATSAPP_BUSINESS_ACCOUNT_ID`, whether the template is `APPROVED` in the configured language with 4
variables and 1 quick reply (`APPROVED in en · 4 variables · 1 button`).

## Using the shop's existing WhatsApp Business app number ("Coexistence")

Meta lets a number already used in the WhatsApp Business **app** also use the Cloud API, so the shop
keeps chatting from the phone while the site sends confirmations. What Meta's page says (read
2026-11-17, developers.facebook.com/docs/whatsapp/embedded-signup/custom-flows/onboarding-business-app-users/;
check it again before starting, it changes):

- **Who can onboard it:** it runs through Embedded Signup, which needs a **Solution Partner or Tech
  Provider**. A single shop's own Meta app usually can't run it; the practical route is a WhatsApp
  Business Solution Provider (BSP) that supports Coexistence, or registering as a Tech Provider.
  (Embedded Signup v2 and v3 were deprecated on 2026-10-15; a provider must use v4 or later.)
- **Requirements:** WhatsApp Business app 2.24.17 or newer; the webhook working; Embedded Signup with
  session logging.
- **Steps (done by the provider):** subscribe the webhook fields `account_update`, `history`,
  `smb_app_state_sync`, `smb_message_echoes`; run Embedded Signup with the Business app onboarding
  feature; on `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING`, onboard the number **without** registering it
  again; check `is_on_biz_app` (true) and `platform_type` (`CLOUD_API`); within 24 hours sync contacts and
  history (`POST /<phone number id>/smb_app_data`, once each).
- **Limits:** a fixed 20 messages per second. On the app, after onboarding: no group chats,
  disappearing or view-once messages, live location, broadcast lists (existing ones become read-only),
  calls, catalog/orders/status business tools, greeting/away messages, quick replies or labels, or
  channels; one-to-one chats and contacts keep working. Up to four linked devices (not WhatsApp for
  Windows or WearOS); onboarding unlinks them first. Messages sent from the app stay free; the site's
  Cloud API messages are billed at Cloud API rates.
- Not confirmed on Meta's page: the countries supported and any other volume limits. Ask the provider.

Without Coexistence, use a **separate number** for the Cloud API (it can't stay on the WhatsApp app),
added in the app's API Setup.

## Testing

The test stack mocks the Graph API (`scripts/parity/lib/mock-routes.ts`: messages, the number, the
templates; `POST /whatsapp/fail` on the control port for Meta's errors). `e2e/whatsapp.spec.ts` covers
sending, the one button, an older message's Cancel tap (ignored), refusals, retries, delivery reports,
resending, orders waiting for their delivery charge, and the Settings check.
