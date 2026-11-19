# BDH customer app: what only you can do

This list covers the accounts, keys, decisions and store material that need the owner, not code. **Never paste a key, password or keystore into a chat, an issue or this repo.** Put secrets straight into EAS (`eas secret` / the EAS dashboard), Vercel environment variables or Firebase, and only tell the developer that they are set. The developer asks before using any of your accounts.

## Decisions recorded (19 November 2026)

| #   | Decision                                                                                                                                                                                                               | Where it is applied                                                                                                                                                |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Replace the Play app `pk.bdh.app` (same package). A new listing only if replacing is impossible, and only after telling you.                                                                                           | [section 2](#2-google-play-replacing-pkbdhapp)                                                                                                                     |
| 2   | No production Supabase setting is changed. Sign-up works as on the website; staff accounts come only from the super admin.                                                                                             | [section 3](#3-sign-up-and-supabase-auth-read-only-check), [DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#sign-up-and-supabase-auth-settings-checked-nothing-changed) |
| 3   | Account deletion anonymises name, phone, email, addresses and device tokens, and keeps order records (id, date, items, totals, payment and delivery status) for **6 years**: **confirm with the client's accountant**. | [BUSINESS_RULES.md](BUSINESS_RULES.md#accounts), [API_CONTRACT.md](API_CONTRACT.md#4-delete-apiaccount)                                                            |
| 4   | NEW **Cancelled** status staff set on cash-on-delivery orders; no customer self-cancel.                                                                                                                                | [BUSINESS_RULES.md](BUSINESS_RULES.md#order-statuses), [API_CONTRACT.md](API_CONTRACT.md#7-a-cancelled-status-staff-set-on-cash-on-delivery-orders)                |
| 5   | A WhatsApp **Cancel** tap also sends a push.                                                                                                                                                                           | [API_CONTRACT.md](API_CONTRACT.md#2-push-notifications)                                                                                                            |
| 6   | No Meta app events, no tracking prompt, no third-party tracking.                                                                                                                                                       | [DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#privacy)                                                                                                               |
| 7   | Phones only. Tablets open in the phone layout.                                                                                                                                                                         | [SCREENS_AND_FLOWS.md](SCREENS_AND_FLOWS.md#sitemap), [NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#supported-os-versions)                                                 |
| 8   | Every version works at least 90 days after a newer one. Soft update prompt; forced only for critical security or breaking API changes; API versioning planned.                                                         | [API_CONTRACT.md](API_CONTRACT.md#api-versioning-and-the-90-day-support-window)                                                                                    |
| 9   | Store listings use the website's contact email.                                                                                                                                                                        | [section 4](#4-contact-email-for-the-store-listings): **not found in the repo**                                                                                    |
| 10  | Don't guess the shop pin or the street addresses.                                                                                                                                                                      | [section 5](#5-shop-map-pin-and-outlet-addresses-needs-real-data)                                                                                                  |
| 11  | Sentry, free plan, no personal data. New errors (app and website server) are emailed to you. You are asked before an account is created.                                                                               | [section 6](#sentry-and-error-emails), [NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#crash-and-error-reporting)                                                            |
| 12  | Push when the delivery charge is set; no quiet hours; no marketing pushes.                                                                                                                                             | [NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#notifications)                                                                                                               |
| 13  | Cap `perPage`, after checking the admin pages.                                                                                                                                                                         | [API_CONTRACT.md](API_CONTRACT.md#8-a-perpage-cap): a cap of 50 would break 5 site pages; **100 for non-admin requests** is proposed                               |
| 14  | Keep guest checkout, with push for guest orders on the same phone.                                                                                                                                                     | [FEATURES.md](FEATURES.md#checkout-online-only)                                                                                                                    |
| —   | Firebase only delivers Android pushes (FCM) and holds no business data. Supabase is the one database for the website and the app.                                                                                      | [NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#notifications), [DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#privacy)                                                         |

## 1. Accounts to create or confirm

| Account                     | What for                                           | Notes                                                                                                                                                                                                         |
| --------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apple Developer Program** | App Store, push (APNs), universal links            | Yearly fee. An organisation account shows the business as the seller and needs a D-U-N-S number; an individual account shows your own name. Note the **Team ID**.                                             |
| **Google Play Console**     | The Android app                                    | See [section 2](#2-google-play-replacing-pkbdhapp). A **new personal** account must run a closed test with at least 12 testers for 14 days before production; an organisation account needs a D-U-N-S number. |
| **Expo account + EAS**      | Builds, store submission, over-the-air updates, CI | The free plan is enough to start. Invite the developer to the Expo organisation.                                                                                                                              |
| **Firebase project**        | **Android push delivery only (FCM)**               | Add the Android app `pk.bdh.app` and upload the **service-account JSON** to EAS (`eas credentials`). Don't turn on Analytics, Crashlytics, Firestore or Firebase Auth: no business data goes to Firebase.     |
| **APNs key (.p8)**          | iOS push                                           | Created in the Apple Developer account (Keys), or by EAS during the first iOS build. Stored in EAS only.                                                                                                      |
| **Google Cloud (Maps)**     | The in-app map                                     | Two **new** keys: Maps SDK for Android (restricted to `pk.bdh.app` and the SHA-1 fingerprints) and Maps SDK for iOS (restricted to the bundle ID). Set daily quotas. The server key stays server-only.        |
| **Sentry** (free plan)      | Crash and error emails                             | **You create it**; the developer asks first ([section 6](#sentry-and-error-emails)).                                                                                                                          |
| **Expo push access token**  | The server's push sender (NEW)                     | Created in the Expo account; goes to Vercel as `EXPO_ACCESS_TOKEN` (production only).                                                                                                                         |

## 2. Google Play: replacing `pk.bdh.app`

**What the repo shows.** I have no Play Console access and didn't ask for any. The repo suggests the Play app (the TWA) was **never built or uploaded**:

- `public/.well-known/assetlinks.json` is empty (`[]`). A published TWA needs its signing fingerprint there.
- `docs/ANDROID_APP.md` says the Bubblewrap folder with the upload keystore is "TODO(BDH): create it with Bubblewrap when the app is first built".
- `lib/pwa.ts` still says "TODO(BDH): the package name chosen when the app is first published".

**What you check** in Play Console → All apps:

1. **`pk.bdh.app` is not there:** there is nothing to replace. The native app is the first release under `pk.bdh.app`, and new apps always use Play App Signing. EAS creates the upload key. Keep a backup ([section 8](#8-signing-keys)).
2. **`pk.bdh.app` is there:** open it → **Test and release → App integrity → App signing**. That page says whether **Play App Signing** is on and shows the upload key and app signing key certificates.
   - **On, and you have the upload keystore** (`bdh-upload.keystore`, alias `bdh`): give it to EAS (`eas credentials` → Android → upload a keystore). The native build gets a higher `versionCode` than the TWA, and users receive it as a normal update, with the listing and reviews kept.
   - **On, but the upload key is lost:** reset it.
     1. Make a new upload key (on your computer):
        ```bash
        keytool -genkeypair -v -keystore bdh-upload-new.jks -alias bdh-upload -keyalg RSA -keysize 2048 -validity 10000
        keytool -export -rfc -keystore bdh-upload-new.jks -alias bdh-upload -file upload_certificate.pem
        ```
     2. Play Console → the app → **Test and release → App integrity → App signing** → **Request upload key reset**. Choose "I lost my upload key" and attach `upload_certificate.pem`. Only the account owner can do this.
     3. Google confirms by email and says from when the new key is accepted. Allow a few days.
     4. Give `bdh-upload-new.jks` to EAS (`eas credentials`) and keep an offline backup with its passwords.
   - **Off (not enrolled), and the original signing key is lost:** the app can't be updated. Only then is a new listing needed, and **you will be told before one is created**.
3. **After the first native upload:**
   - copy the **app signing key SHA-256** into `public/.well-known/assetlinks.json` (App Links)
   - add the **SHA-1** values to the Android Maps key's restriction

## 3. Sign-up and Supabase Auth: read-only check

Nothing was changed. The repo documents production as **"Allow new users to sign up: off"** and **"Confirm email: off"**, which is also the local setting. The website creates customer accounts itself through the server, already confirmed, with no confirmation email, at 10 sign-ups an hour per IP. Details are in [DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#sign-up-and-supabase-auth-settings-checked-nothing-changed).

- **To confirm the live value** without changing it: open Supabase → the production project → **Authentication → Sign In / Providers**, and read the two switches. Tell me what they show.
- **Email confirmation:** you asked for sign-up "with email confirmation", but the website has none today. See [remaining question 1](#remaining-open-questions).

## 4. Contact email for the store listings

**No address was found in the repo:**

- `CONTACT_EMAIL_TO` is empty in `.env.example` and in the local `.env.local`, and there is no `.env.production.local`.
- The Contact page shows the form, the phone and WhatsApp (0326 7888 628) and the outlets, but **no email address**.
- The production value lives only in **Vercel → the project → Settings → Environment Variables → `CONTACT_EMAIL_TO` (Production)**.

Read it there, or tell me the address. It is not a secret. It goes into both store listings, the deletion page and the privacy policy.

## 5. Shop map pin and outlet addresses (needs real data)

**Needs the real map pin (latitude and longitude) and street addresses.** The placeholders stay until the client gives them. What the website stores today (`lib/store-contact.ts`):

| Outlet                 | Area (stored)   | Map pin stored                                               | Street address         |
| ---------------------- | --------------- | ------------------------------------------------------------ | ---------------------- |
| Outlet 1               | Urdu Bazar      | 30.663578, 73.109596                                         | **not stored: needed** |
| Outlet 2               | Pakpattan Bazar | 30.663490, 73.109848                                         | **not stored: needed** |
| Outlet 3               | Sadar Bazar     | 30.664055, 73.109756                                         | **not stored: needed** |
| The shop (`STORE_PIN`) | Sahiwal         | 30.6682, 73.1114: **a placeholder** in the centre of Sahiwal | n/a                    |

- The three outlet pins are stored but unconfirmed: they are within about 70 m of each other. Please confirm each pin with the client.
- The **delivery area's centre** is a separate setting: the shop location the admin sets in **Admin → Settings** (`store_settings`). Set it once the real pin is known.
- **Spelling:** the website stores "Pakpattan Bazar"; you wrote "Pak Pattan Bazar" ([remaining question 6](#remaining-open-questions)).

<a id="sentry-and-error-emails"></a>

## 6. Sentry and error emails

**Ask the developer before creating anything.** You create the account; the developer only adds the SDKs.

1. **Account:** sign up at sentry.io on the **free (Developer) plan** with **ahtasham067@gmail.com**, and pick the data region. The free plan has one user and a monthly event limit.
2. **Projects:** create two, `bdh-app` (React Native) and `bdh-web` (Next.js).
3. **Privacy:** in each project, open **Settings → Security & Privacy** and set:
   - **Data Scrubber** on
   - **Use Default Scrubbers** on
   - **Prevent Storing of IP Addresses** on
   - **Additional Sensitive Fields:** `token`, `refreshToken`, `guestToken`, `password`, `phone`, `phone_number`, `email`, `name`, `address`, `authorization`

   The code scrubs these too, before anything is sent.

4. **Email alerts:** in each project, open **Alerts → Create Alert → Issues** and use:
   - **When:** "A new issue is created" **or** "The issue changes state from resolved to unresolved"
   - **Then:** send a notification to the member **ahtasham067@gmail.com**
   - **Name:** "New error → email"
5. **Notifications:** **User Settings → Notifications → Issue alerts**: email on. Check that the address is verified.
6. **Keys:**
   - **Organization auth token** (for uploading source maps): put it in EAS secrets and in Vercel as `SENTRY_AUTH_TOKEN`.
   - **App DSN:** goes into the app's config (`EXPO_PUBLIC_SENTRY_DSN`). A DSN is meant to be public.
   - **Web DSN:** goes into Vercel as `SENTRY_DSN` (server only).
7. **Tell the developer the names are set.** Then:
   - the website's server errors are added in M0 (`@sentry/nextjs`, server only)
   - the app's crashes are added in M1
   - a test error in each confirms that the email arrives

## 7. Identity, assets and store listing

| Item                                     | Needed                                                                                                     | Today / suggestion                                                                                                                                                                                       |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App name                                 | Store name (≤ 30 characters) and home-screen name                                                          | Store "Bharawan Di Hatti"; home screen "BDH" (`lib/brand.ts`, `lib/pwa.ts`)                                                                                                                              |
| Subtitle / short description             | iOS subtitle ≤ 30, Play short description ≤ 80                                                             | "Kids, Toys & Stationery" (the logo's line)                                                                                                                                                              |
| Bundle ID (iOS) and package (Android)    | Permanent once published                                                                                   | `pk.bdh.app` on both                                                                                                                                                                                     |
| Icon                                     | 1024×1024 PNG, no transparency (iOS); adaptive foreground and background plus a monochrome layer (Android) | The BDH mark on the navy tile `#1E2A78` (`lib/logo-mark.ts`, `scripts/pwa/icons.ts`)                                                                                                                     |
| Splash                                   | Logo on a plain background                                                                                 | The mark on sky `#DCEBF7`                                                                                                                                                                                |
| Colours                                  | Exactly the website's                                                                                      | `app/theme-pastel.css` (navy `#1E2A78`, blue `#2F4A9E`, sky `#DCEBF7`, pink `#FADADD`, butter `#FFE9A8`)                                                                                                 |
| Privacy policy URL                       | Both stores                                                                                                | `<site>/privacy-policy`. It must add: push token, app version, crash reports (Sentry, scrubbed), location on request, Firebase for push delivery only, no tracking, and the deletion and retention rule. |
| Account / data deletion URL              | Google Play (a web page, reachable without the app)                                                        | NEW page, for example `<site>/account/delete`: what is anonymised and the 6-year retention                                                                                                               |
| Support URL and email                    | Both stores                                                                                                | `<site>/contact` and the address from [section 4](#4-contact-email-for-the-store-listings)                                                                                                               |
| Full description, keywords, category     | Play full description ≤ 4,000; iOS keywords ≤ 100; category Shopping                                       | The developer drafts them from `lib/faq.ts` and `lib/llms-txt.ts` for your approval                                                                                                                      |
| Screenshots                              | iPhone (the size App Store Connect asks for) and Android phone; Play feature graphic 1024×500              | Phones only. With `supportsTablet: false`, iPad screenshots aren't needed.                                                                                                                               |
| Content rating, Data safety, App privacy | Questionnaires in both consoles                                                                            | No tracking, no ads; "Data Not Used to Track You" ([DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#privacy))                                                                                                 |
| Export compliance                        | iOS                                                                                                        | Standard HTTPS only, so exempt (`ITSAppUsesNonExemptEncryption: false`)                                                                                                                                  |
| App Review demo account                  | A production customer login with a saved address                                                           | Create one and give it to Apple in App Store Connect, not to the developer in chat                                                                                                                       |

## 8. Signing keys

- **Android:** follow [section 2](#2-google-play-replacing-pkbdhapp). The app signing key stays with Google (Play App Signing); only the upload key is yours or EAS's.
- **iOS:** EAS creates and stores the distribution certificate and provisioning profiles when you log in with your Apple account during `eas build`. You keep the Apple login.
- **Backups:** run `eas credentials` and download a backup of every key to an offline place you control.

## 9. Inputs the developer needs from you

1. The production site address (`NEXT_PUBLIC_SITE_URL`). The docs use `www.example.com`.
2. The Apple **Team ID**.
3. What Play Console shows for `pk.bdh.app` ([section 2](#2-google-play-replacing-pkbdhapp)).
4. The two Supabase Auth switches, read only ([section 3](#3-sign-up-and-supabase-auth-read-only-check)).
5. The contact email ([section 4](#4-contact-email-for-the-store-listings)).
6. The real shop pin and the three street addresses, from the client ([section 5](#5-shop-map-pin-and-outlet-addresses-needs-real-data)).
7. Sentry set up ([section 6](#sentry-and-error-emails)), Firebase, the EAS keys and the Google Cloud keys (names only in chat).
8. The accountant's confirmation of the 6-year retention.
9. Answers to the questions below.

## Remaining open questions

1. **Email confirmation at sign-up.** The website has **none** today: the server creates accounts already confirmed. Should the app stay exactly like the website, or should email confirmation be added to **both**? Adding it is a website change that needs:
   - a confirmation email through Resend
   - a confirm link that opens the app
   - a rule for unconfirmed accounts (may they order?)
2. **Staff "Cancelled": confirm the proposed defaults.**
   - allowed from Pending, Approved or On the way, never after Delivered
   - final, with no undo
   - the stock goes back and the order's revenue is removed
3. **WhatsApp Cancel.** Today it puts the order **on hold**: it stays Pending, is marked "declined", and the shop calls. The decided push says the same ("Order #123 is on hold. We'll call you shortly."). Should a WhatsApp Cancel instead **cancel** the order outright? That would be a website change.
4. **`perPage` cap.** A cap of 50 would break the admin orders page totals, the dashboard, the manual order product picker, the sitemap and long wishlists ([API_CONTRACT.md](API_CONTRACT.md#8-a-perpage-cap)). Is a cap of **100 for non-admin requests**, in the route handlers, acceptable (one parity recording updated)?
5. **Google Play:** does `pk.bdh.app` already exist in Play Console? The repo suggests it was never published.
6. **Outlet name spelling:** "Pakpattan Bazar" (as stored) or "Pak Pattan Bazar"?
7. **Guest data deletion:** guests have no account to delete. Should the deletion page also take a guest's request (phone number plus order number), with staff anonymising those orders (a NEW admin action)?
8. **Retention for other orders:** the 6 years applies to deleted accounts. Should orders of active customers and guests also be removed after 6 years, or kept as today?
