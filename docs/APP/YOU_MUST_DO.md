# BDH customer app: what only you can do

This list covers the accounts, keys, decisions and store material that need the owner, not code. **Never paste a key, password or keystore into a chat, an issue or this repo.** Put secrets straight into EAS (`eas secret` / the EAS dashboard), Vercel environment variables or Firebase, and only tell the developer that they are set.

## 1. Accounts to create or confirm

| Account                     | What for                                                  | Notes                                                                                                                                                                                                                                                  |
| --------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Apple Developer Program** | Publishing on the App Store, push (APNs), universal links | Yearly fee. An organisation account shows the business as the seller and needs a D-U-N-S number; an individual account shows your own name. Note the **Team ID** (needed for universal links).                                                         |
| **Google Play Console**     | Publishing on Google Play                                 | One-time fee. Does the account that holds (or will hold) the TWA `pk.bdh.app` already exist? A **new personal** account must run a closed test with at least 12 testers for 14 days before production. An organisation account needs a D-U-N-S number. |
| **Expo account + EAS**      | Builds, store submission, over-the-air updates, CI        | The free plan is enough to start. A paid plan gives more builds and CI minutes. Invite the developer to the Expo organisation.                                                                                                                         |
| **Firebase project**        | Android push (FCM v1)                                     | Create the project and add the Android app with its package name. Upload the **service-account JSON** to EAS (`eas credentials`).                                                                                                                      |
| **APNs key (.p8)**          | iOS push                                                  | Created in the Apple Developer account (Keys), or let EAS create it during the first iOS build. Stored in EAS only.                                                                                                                                    |
| **Google Cloud (Maps)**     | The in-app map                                            | Create **two new keys**: Maps SDK for Android (restricted to the package name and the SHA-1 fingerprints) and Maps SDK for iOS (restricted to the bundle ID). Set daily quotas. The existing server key stays server-only.                             |
| **Sentry** (or your choice) | Crash reports                                             | A project for the app. The DSN can go in the app; the auth token for uploading source maps goes in EAS secrets.                                                                                                                                        |
| **Expo push access token**  | The server's push sender (NEW)                            | Created in the Expo account. It goes to Vercel as `EXPO_ACCESS_TOKEN` (production only).                                                                                                                                                               |

## 2. Identity, assets and store listing

| Item                                     | Needed                                                                                                                                     | Today / suggestion                                                                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App name                                 | Store name (≤ 30 characters) and home-screen name                                                                                          | Store "Bharawan Di Hatti"; home screen "BDH" (`lib/brand.ts`, `lib/pwa.ts`)                                                                                                     |
| Subtitle / short description             | iOS subtitle ≤ 30, Play short description ≤ 80                                                                                             | "Kids, Toys & Stationery" (the logo's line)                                                                                                                                     |
| Bundle ID (iOS) and package (Android)    | Permanent once published                                                                                                                   | `pk.bdh.app` on both ([question 1](#open-questions))                                                                                                                            |
| Icon                                     | 1024×1024 PNG, no transparency (iOS); adaptive foreground and background plus a monochrome layer (Android)                                 | The BDH mark on the navy tile `#1E2A78` (`lib/logo-mark.ts`), as the website's icons (`scripts/pwa/icons.ts`)                                                                   |
| Splash                                   | Logo on a plain background                                                                                                                 | The mark on sky `#DCEBF7` (the PWA's background colour)                                                                                                                         |
| Colours                                  | Exactly the website's                                                                                                                      | `app/theme-pastel.css` (navy `#1E2A78`, blue `#2F4A9E`, sky `#DCEBF7`, pink `#FADADD`, butter `#FFE9A8`)                                                                        |
| Privacy policy URL                       | Both stores                                                                                                                                | `<site>/privacy-policy` exists. It must add the app's data: push token, app version, crash reports, location on request ([DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#privacy)). |
| Account / data deletion URL              | Google Play (a web page, reachable without the app)                                                                                        | NEW page, for example `<site>/account/delete` (server work M0)                                                                                                                  |
| Support URL and email                    | Both stores                                                                                                                                | `<site>/contact`; a support **email** is needed                                                                                                                                 |
| Full description, keywords, category     | Play full description ≤ 4,000; iOS keywords ≤ 100; category Shopping                                                                       | The developer can draft them from `lib/faq.ts` and `lib/llms-txt.ts` for your approval                                                                                          |
| Screenshots                              | iPhone (largest size App Store Connect asks for), iPad if tablets are supported, Android phone (and tablet); Play feature graphic 1024×500 | Taken from the preview build with seeded demo data                                                                                                                              |
| Content rating, Data safety, App privacy | Questionnaires in both consoles                                                                                                            | Answers from [DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#privacy); no tracking, no ads                                                                                          |
| Export compliance                        | iOS                                                                                                                                        | Standard HTTPS only, so exempt (`ITSAppUsesNonExemptEncryption: false`)                                                                                                         |
| App Review demo account                  | A production customer login with a saved address                                                                                           | Create one; give it to Apple in App Store Connect, not to the developer in chat                                                                                                 |

## 3. Signing keys

- **Android:**
  - **If the native app replaces the TWA listing:** it must be signed with the **same upload key** as the TWA (the keystore in the Bubblewrap folder, `docs/ANDROID_APP.md`), or Google must reset the upload key first.
  - **For a new listing:** EAS can create and hold the upload key.
  - Either way, after the first upload, copy the **App signing key SHA-256** from Play Console into `public/.well-known/assetlinks.json` (App Links) and the SHA-1 into the Maps key restriction.
- **iOS:** EAS creates and stores the distribution certificate and provisioning profiles when you log in with your Apple account during `eas build`. You keep the Apple login; the developer never needs your password.
- **Backups:** run `eas credentials` and download a backup of every key to an offline place you control.

## 4. Inputs the developer needs from you

1. The production site address (`NEXT_PUBLIC_SITE_URL`). It is the API base and the universal-link domain. The docs use `www.example.com`.
2. The Apple **Team ID** and the final bundle ID and package name.
3. Confirmation that the accounts in section 1 exist, and the developer invited to Expo, App Store Connect (App Manager role) and Play Console (release manager role).
4. The keys set in EAS, Vercel and Google Cloud (names only in chat).
5. Answers to the open questions below.
6. Approval of the store texts and screenshots.

## Open questions

These could not be answered from the code.

1. **TWA or new listing:** should the native app **replace the existing Play app** `pk.bdh.app` (the TWA)? Replacing keeps the listing, reviews and users, and they update automatically, but it needs the TWA's upload key. The alternative is a new listing with a new package name.
2. **Production sign-ups:** is "Allow new users to sign up" **off** in the production Supabase Auth settings? Local `supabase/config.toml` has it off. Accounts are created by the server, so it can be off.
3. **Account deletion:** when a customer deletes their account, which order records must the shop keep, and for how long (accounting, tax)? The plan keeps orders with the customer's details anonymised.
4. **Cancelling COD orders:** staff can't mark a cash-on-delivery order "Cancelled" today; the admin's statuses are Pending, Approved, On the way and Delivered. Should a **Cancelled** status be added, so the "order cancelled" push can fire for COD orders? Should customers be able to cancel a pending order themselves?
5. **WhatsApp Cancel:** should a WhatsApp **Cancel** tap (today: order on hold, "declined") also send a push? What should it say?
6. **Meta in the app:** should the app send Meta app events (like the website's Pixel)? If yes, iOS needs the tracking (ATT) prompt and the privacy forms change.
7. **Tablets:** support iPad and Android tablets with the wider layouts (6–10 brand chips, inline filters), or phones only?
8. **Old versions:** how long must old app versions keep working before `minimumVersion` forces an update (for example 90 days)?
9. **Support email** for the store listings and the deletion page.
10. **Shop details:** the shop's **map pin** (`STORE_PIN` in `lib/store-contact.ts` is still a `TODO(BDH)` placeholder) and the outlets' street addresses, for the app's "Visit us" and the delivery-area centre.
11. **Crash reporting:** is Sentry acceptable (its data is stored outside Pakistan), or should another tool be used?
12. **Push details:** send a push when the delivery charge is set? Should there be quiet hours (no pushes at night, shop time)?
13. **Page size:** may the server cap `perPage` (for example at 50)? It is a small server behaviour change. The admin pages would be checked first.
14. **Guest checkout:** keep it in the app, as on the website (assumed yes), including push for guest orders on the same phone?
