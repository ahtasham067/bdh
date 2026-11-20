# BDH customer app: what only you can do

This list covers the accounts, keys, decisions and store material that need the owner, not code. **Never paste a key, password or keystore into a chat, an issue or this repo.** Put secrets straight into EAS (`eas secret` / the EAS dashboard), Vercel environment variables or Firebase, and only tell the developer that they are set. The developer asks before using any of your accounts.

## Decisions recorded (19 November 2026, updated)

| Topic                          | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Where it is applied                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Play app                       | Replace `pk.bdh.app` if it exists; a new listing only if replacing is impossible, and only after telling you. Checked: **no app exists yet**.                                                                                                                                                                                                                                                                                                                                                                                         | [section 2](#2-google-play-what-was-checked)                                                                                                                                                              |
| Sign-up                        | Exactly as on the website, not changed: account created at once, no confirmation email, 10 sign-ups an hour per IP. No production Supabase setting changed. Staff accounts only from the super admin.                                                                                                                                                                                                                                                                                                                                 | [DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#sign-up-and-supabase-auth-settings-checked-nothing-changed)                                                                                                   |
| Phone and email on orders      | An order needs a phone (validated as on the website), not an email, on the website and in the app.                                                                                                                                                                                                                                                                                                                                                                                                                                    | [BUSINESS_RULES.md](BUSINESS_RULES.md#phone-and-email-at-checkout-decided): logged-in checkout needs NEW work                                                                                             |
| Order statuses                 | Pending, Approved, On the way, Delivered. Orders can't be cancelled, by staff or customers. **Delivered is final.**                                                                                                                                                                                                                                                                                                                                                                                                                   | [API_CONTRACT.md](API_CONTRACT.md#7-delivered-is-final): **not enforced today**, NEW API check and database trigger                                                                                       |
| WhatsApp                       | The message is a **confirmation only**: one button, Confirm. Today's template and code still have a second button; changing them is NEW work (Meta re-approval)                                                                                                                                                                                                                                                                                                                                                                       | [API_CONTRACT.md](API_CONTRACT.md#11-whatsapp-confirmation-only)                                                                                                                                          |
| Guests                         | No account, nothing to delete. Their data stays; they can ask the shop by phone or email.                                                                                                                                                                                                                                                                                                                                                                                                                                             | [BUSINESS_RULES.md](BUSINESS_RULES.md#accounts)                                                                                                                                                           |
| "Delete my account"            | **Disables** the account: no login, push tokens removed, all data kept, no retention period. The deletion page and in-app button stay. The privacy policy and store forms say so honestly.                                                                                                                                                                                                                                                                                                                                            | [API_CONTRACT.md](API_CONTRACT.md#4-delete-apiaccount): **store-policy risk**, see question 1                                                                                                             |
| Tracking                       | No Meta app events, no tracking prompt, no third-party tracking.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | [DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#privacy)                                                                                                                                                      |
| Devices                        | Phones only; tablets open in the phone layout.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | [NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#supported-os-versions)                                                                                                                                              |
| Updates                        | Every version works at least 90 days after a newer one. Soft prompt; forced only for critical security or breaking API changes.                                                                                                                                                                                                                                                                                                                                                                                                       | [API_CONTRACT.md](API_CONTRACT.md#api-versioning-and-the-90-day-support-window)                                                                                                                           |
| Contact email                  | **ahtasham067@gmail.com** (given by the owner) for the store listings, the deletion page and the privacy policy.                                                                                                                                                                                                                                                                                                                                                                                                                      | [section 4](#4-contact-email-for-the-store-listings)                                                                                                                                                      |
| Outlets                        | Names exactly as stored, not corrected. The map pin is your to-do.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | [section 5](#5-outlets-as-stored-please-confirm)                                                                                                                                                          |
| Errors                         | Sentry free plan, scrubbed. New errors from the app and the website's server go to **ahtasham067@gmail.com**. You are asked before an account is created.                                                                                                                                                                                                                                                                                                                                                                             | [section 6](#6-sentry-and-error-emails)                                                                                                                                                                   |
| Push                           | Order updates only (placed, confirmed, shipped, delivered, delivery charge set); no quiet hours; no marketing.                                                                                                                                                                                                                                                                                                                                                                                                                        | [NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#notifications)                                                                                                                                                      |
| `perPage`                      | Cap it after checking the admin pages: a cap of 50 would break 5 site pages; **100 for non-admin requests** is proposed.                                                                                                                                                                                                                                                                                                                                                                                                              | [API_CONTRACT.md](API_CONTRACT.md#9-a-perpage-cap), question 4                                                                                                                                            |
| Firebase                       | Android push delivery (FCM) only, no business data. Supabase is the one database for the website and the app.                                                                                                                                                                                                                                                                                                                                                                                                                         | [NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#notifications)                                                                                                                                                      |
| Product pictures (20 Nov 2026) | Cart and checkout lines show the picture saved with the cart line, never the current cover; a missing file shows the placeholder, without errors. The thumbnails in checkout, order confirmation and order details stay, as an app-only presentation addition with no extra API call. The image cache is capped at 150 MB, set in native code and confirmed in the first build. The app uses only the website's own Cloudinary sizes. Keeping files still used by orders, carts and wishlists is a separate, recommended website fix. | [SCREENS_AND_FLOWS.md](SCREENS_AND_FLOWS.md#product-pictures-every-screen), [NON_FUNCTIONAL.md](NON_FUNCTIONAL.md#images), [API_CONTRACT.md](API_CONTRACT.md#server-follow-ups-recommended-website-fixes) |
| Product not found              | Title "Product not found", message "This product is no longer available.", and the website's 404 buttons Shop products and Go to the home page.                                                                                                                                                                                                                                                                                                                                                                                       | [SCREENS_AND_FLOWS.md](SCREENS_AND_FLOWS.md#product)                                                                                                                                                      |

## 1. Accounts to create or confirm

| Account                     | What for                                           | Notes                                                                                                                                                                  |
| --------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apple Developer Program** | App Store, push (APNs), universal links            | Yearly fee. An organisation account shows the business as the seller and needs a D-U-N-S number; an individual account shows your own name. Note the **Team ID**.      |
| **Google Play Console**     | The Android app                                    | Exists but isn't finished ([section 2](#2-google-play-what-was-checked)).                                                                                              |
| **Expo account + EAS**      | Builds, store submission, over-the-air updates, CI | The free plan is enough to start. Invite the developer to the Expo organisation.                                                                                       |
| **Firebase project**        | **Android push delivery only (FCM)**               | Add the Android app `pk.bdh.app` and upload the **service-account JSON** to EAS (`eas credentials`). Don't turn on Analytics, Crashlytics, Firestore or Firebase Auth. |
| **APNs key (.p8)**          | iOS push                                           | Created in the Apple Developer account (Keys), or by EAS during the first iOS build. Stored in EAS only.                                                               |
| **Google Cloud (Maps)**     | The in-app map                                     | Two **new** keys: Maps SDK for Android (restricted to `pk.bdh.app` and the SHA-1 fingerprints) and Maps SDK for iOS (restricted to the bundle ID). Set daily quotas.   |
| **Sentry** (free plan)      | Crash and error emails                             | **You create it**; the developer asks first ([section 6](#6-sentry-and-error-emails)).                                                                                 |
| **Expo push access token**  | The server's push sender (NEW)                     | Created in the Expo account; goes to Vercel as `EXPO_ACCESS_TOKEN` (production only).                                                                                  |

## 2. Google Play: what was checked

**On this machine** (file names only; no key or password was opened):

- `docs/ANDROID_APP.md` expects the TWA project in a folder next to the repo, reached through `~/bdh-android`. **That link and folder don't exist.** The doc itself still says "TODO(BDH): create it with Bubblewrap when the app is first built".
- **No BDH keystore** (`bdh-upload.keystore`), no `KEYSTORE-PASSWORDS-KEEP-SAFE.txt` and no `twa-manifest.json` for BDH were found, in the home folder or in `/media/ahtasham/Partion C6/projects/`.
- Only the Bubblewrap toolchain settings exist (`~/.bubblewrap/config.json`). A TWA folder for **another client's** app is in the projects folder; it was not opened.
- `public/.well-known/assetlinks.json` is empty (`[]`).

**In Play Console** (Chrome was logged in as ahtasham067@gmail.com; looked at only, nothing changed):

- One developer account, **"Ahtasham Naeem"**, a **Personal account**.
- Its set-up isn't finished:
  - "Google is verifying your identity": documents uploaded, which may take a few days.
  - "Verify your contact phone number": **Action required**.
- The Console says **"Complete account verifications to create apps"**, so **no app exists**: `pk.bdh.app` was never created. There is no Play App Signing status or upload key yet.

**What this means:**

- There is **nothing to replace**. The native app will be the **first release** under `pk.bdh.app`.
- New apps always use **Play App Signing**: Google holds the app signing key, and EAS creates the upload key. Keep a backup ([section 8](#8-signing-keys)).
- After the first upload:
  - copy the **app signing key SHA-256** (Test and release → App integrity → App signing) into `public/.well-known/assetlinks.json`
  - copy the **SHA-1** into the Android Maps key's restriction

**What you must do:**

1. In Play Console, open **Verify your contact phone number → View details** and finish it. Then wait for the identity check.
2. Decide which account publishes the app ([question 3](#remaining-open-questions)):
   - **This personal account:**
     - the store shows "Ahtasham Naeem" as the developer
     - a new personal account must run a **closed test with at least 12 testers for 14 days** before production
   - **An organisation account** for the client: the business is shown as the seller, and it needs a D-U-N-S number.
   - An app can be transferred between accounts later.
3. **If an upload key is ever lost** (after the first release): Play Console → the app → **Test and release → App integrity → App signing → Request upload key reset**, with a new certificate made by `keytool -export -rfc`. Only the account owner can do it.

## 3. Sign-up and Supabase Auth: read-only check

Decided: sign-up stays exactly as on the website, and no production Supabase setting is changed.

- **In the repo:** production is documented as **"Allow new users to sign up: off"** and **"Confirm email: off"**, the same as the local setting. The website creates customer accounts through the server, already confirmed, with no confirmation email ([DATA_AND_SECURITY.md](DATA_AND_SECURITY.md#sign-up-and-supabase-auth-settings-checked-nothing-changed)).
- **To confirm the live value** without changing it: Supabase → the production project → **Authentication → Sign In / Providers**. Read the two switches and tell me what they show.

## 4. Contact email for the store listings

**Decided: ahtasham067@gmail.com.** It goes into both store listings (support email), the account deletion page and the privacy policy.

- It is shown **publicly** on both store pages.
- The repo doesn't hold it: `CONTACT_EMAIL_TO` is empty in `.env.example` and `.env.local`, and the Contact page shows no email.
- If the website's contact form should reach the same inbox, set `CONTACT_EMAIL_TO` to this address in **Vercel → Settings → Environment Variables (Production)**. That is your action; nothing was changed.

## 5. Outlets as stored (please confirm)

These are exactly as the website stores them (`lib/store-contact.ts`, `STORE_OUTLETS`), not corrected:

| Name     | Area            | Shown as                    | Map pin stored       | Street address |
| -------- | --------------- | --------------------------- | -------------------- | -------------- |
| Outlet 1 | Urdu Bazar      | "Outlet 1, Urdu Bazar"      | 30.663578, 73.109596 | not stored     |
| Outlet 2 | Pakpattan Bazar | "Outlet 2, Pakpattan Bazar" | 30.663490, 73.109848 | not stored     |
| Outlet 3 | Sadar Bazar     | "Outlet 3, Sadar Bazar"     | 30.664055, 73.109756 | not stored     |

- **In one sentence** (FAQ, llms.txt, structured data): "Urdu Bazar, Pakpattan Bazar and Sadar Bazar". `docs/APP/FEATURES.md` lists "three outlets" without names, and CLAUDE.md uses the same three names.
- **Your to-do: the real map pin and the street addresses.**
  - The shop pin `STORE_PIN` (30.6682, 73.1114) is a placeholder in the centre of Sahiwal.
  - The three outlet pins above are stored but unconfirmed: they are within about 70 m of each other.
  - The delivery area's centre is set separately, in **Admin → Settings**, once the pin is known.

<a id="sentry-and-error-emails"></a>

## 6. Sentry and error emails

**Ask the developer before creating anything.** You create the account; the developer only adds the SDKs.

1. **Account:** sign up at sentry.io on the **free (Developer) plan** with **ahtasham067@gmail.com**, and pick the data region.
2. **Projects:** create two, `bdh-app` (React Native) and `bdh-web` (Next.js).
3. **Privacy:** in each project, open **Settings → Security & Privacy** and set:
   - **Data Scrubber** on
   - **Use Default Scrubbers** on
   - **Prevent Storing of IP Addresses** on
   - **Additional Sensitive Fields:** `token`, `refreshToken`, `guestToken`, `password`, `phone`, `phone_number`, `email`, `name`, `address`, `authorization`
4. **Email alerts:** in each project, open **Alerts → Create Alert → Issues** and use:
   - **When:** "A new issue is created" **or** "The issue changes state from resolved to unresolved"
   - **Then:** send a notification to the member **ahtasham067@gmail.com**
5. **Notifications:** **User Settings → Notifications → Issue alerts**: email on, with the address verified.
6. **Keys:**
   - **Organization auth token:** EAS secrets and Vercel `SENTRY_AUTH_TOKEN` (source maps).
   - **App DSN:** `EXPO_PUBLIC_SENTRY_DSN`. A DSN is meant to be public.
   - **Web DSN:** Vercel `SENTRY_DSN` (server only).
7. **Tell the developer the names are set.** Then:
   - the website's server errors are added in M0
   - the app's crashes are added in M1
   - a test error in each confirms that the email arrives

## 7. Identity, assets and store listing

| Item                                  | Needed                                                               | Today / suggestion                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App name                              | Store name (≤ 30 characters) and home-screen name                    | Store "Bharawan Di Hatti"; home screen "BDH" (`lib/brand.ts`, `lib/pwa.ts`)                                                                                                                                                                                                                                                                                                  |
| Subtitle / short description          | iOS subtitle ≤ 30, Play short description ≤ 80                       | "Kids, Toys & Stationery" (the logo's line)                                                                                                                                                                                                                                                                                                                                  |
| Bundle ID (iOS) and package (Android) | Permanent once published                                             | `pk.bdh.app` on both                                                                                                                                                                                                                                                                                                                                                         |
| Icon and splash                       | 1024×1024 PNG icon; adaptive and monochrome layers (Android); splash | The BDH mark on navy `#1E2A78` (`lib/logo-mark.ts`, `scripts/pwa/icons.ts`); splash on sky `#DCEBF7`                                                                                                                                                                                                                                                                         |
| Colours                               | Exactly the website's                                                | `app/theme-pastel.css`                                                                                                                                                                                                                                                                                                                                                       |
| Privacy policy URL                    | Both stores                                                          | `<site>/privacy-policy` must add:<br>• the push token and app version<br>• crash reports (Sentry, scrubbed)<br>• location on request<br>• Firebase for push delivery only<br>• no tracking<br>• honestly: "Deleting your account closes it: you can no longer log in and notifications stop. Your orders and the details you gave with them are kept in the shop's records." |
| Account deletion URL                  | Google Play (a web page, reachable without the app)                  | NEW page `<site>/account/delete`, with the same honest wording                                                                                                                                                                                                                                                                                                               |
| Support URL and email                 | Both stores                                                          | `<site>/contact` and **ahtasham067@gmail.com**                                                                                                                                                                                                                                                                                                                               |
| Full description, keywords, category  | Play full description ≤ 4,000; iOS keywords ≤ 100; category Shopping | The developer drafts them from `lib/faq.ts` and `lib/llms-txt.ts` for your approval                                                                                                                                                                                                                                                                                          |
| Screenshots                           | iPhone and Android phone; Play feature graphic 1024×500              | Phones only (no iPad screenshots with `supportsTablet: false`)                                                                                                                                                                                                                                                                                                               |
| Data safety / App privacy             | Questionnaires in both consoles                                      | No tracking, no ads ("Data Not Used to Track You"). Answer honestly that a deletion request **disables the account and keeps the data**.                                                                                                                                                                                                                                     |
| Export compliance                     | iOS                                                                  | Standard HTTPS only, so exempt (`ITSAppUsesNonExemptEncryption: false`)                                                                                                                                                                                                                                                                                                      |
| App Review demo account               | A production customer login with a saved address                     | Create one and give it to Apple in App Store Connect, not to the developer in chat                                                                                                                                                                                                                                                                                           |

## 8. Signing keys

- **Android:** EAS creates the upload key for the first release, and Google holds the app signing key (Play App Signing). Download a backup with `eas credentials` and keep it offline.
- **iOS:** EAS creates and stores the distribution certificate and provisioning profiles when you log in with your Apple account during `eas build`. You keep the Apple login.

## 9. Inputs the developer needs from you

1. The production site address (`NEXT_PUBLIC_SITE_URL`). The docs use `www.example.com`.
2. The Apple **Team ID**.
3. The Play account finished ([section 2](#2-google-play-what-was-checked)), and which account publishes.
4. The two Supabase Auth switches, read only ([section 3](#3-sign-up-and-supabase-auth-read-only-check)).
5. The outlets confirmed, plus the real shop pin and street addresses from the client ([section 5](#5-outlets-as-stored-please-confirm)).
6. Sentry ([section 6](#6-sentry-and-error-emails)), Firebase, the EAS keys and the Google Cloud keys, set up (names only in chat).
7. Answers to the questions below.

## Remaining open questions

1. **Account deletion vs store rules.** Disabling with all data kept goes against both stores' written policies:
   - **Apple 5.1.1(v):** "only offering to temporarily deactivate or disable an account is insufficient"
   - **Google Play:** "temporary account deactivation, disabling, or 'freezing' the app account does not qualify as account deletion"

   App review may reject the app, or Play may act later. Choose one:
   - **(a) keep disabling** and accept the risk
   - **(b) a lower-risk middle ground:** delete the login and the profile's personal fields, and keep only the order records the shop needs for its accounts, disclosed in the policy

   Google's help page lets an app keep some data for reasons such as security, fraud prevention or legal compliance, if disclosed. Check the current wording of both stores' pages before deciding.

2. **Disabled accounts:** the email and phone stay registered while the row exists, so the person can't register again with them. Should the shop be able to **re-enable** an account on request, or should the same email or phone be allowed to register again?
3. **Which Play account publishes?** Your personal "Ahtasham Naeem" account (shown as the developer; 12 testers for 14 days first), or an organisation account for the client?
4. **`perPage` cap:** a cap of 50 would break the admin orders totals, the dashboard, the manual order picker, the sitemap and long wishlists. Is a cap of **100 for non-admin requests** acceptable?
5. **Register still needs an email:** orders won't need one, but register requires an email, because it is the password-reset address. Keep that, or allow phone-only accounts? Phone-only accounts couldn't reset their password today.
6. **Outlets:** do the names and spellings in [section 5](#5-outlets-as-stored-please-confirm) look right?
7. **Cloudinary strict transformations (not checked).** You chose to skip the read-only check on 20 November 2026. Only the Cloudinary console shows the switch (Settings → Security → Strict transformations, and Transformations → "allowed for strict"). The app doesn't depend on it: it requests only the website's own sizes (`f_auto,q_auto,c_limit,w_` 56, 112, 160, 320, 480, 640, 960, 1280). If you ever turn it on, keep those allowed.
