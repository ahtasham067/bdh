# The installable app and the Android app

The shop installs as an app: from the browser (a Progressive Web App), and from Google Play as
**BDH** (`pk.bdh.app`). The Play app is a Trusted Web Activity (TWA): Chrome
shows https://www.example.com full screen, without its address bar. It runs the live site,
so a website deployment reaches the app at once and needs no new app version. Only a change to
the app itself (its name, icon, colours, shortcuts or Android settings) needs a new build on
Google Play.

**Since November 2026** the Play app under `pk.bdh.app` is to be the native app instead (the `bdh-app`
repository; `docs/PRODUCTION_DEPLOYMENT_GUIDE.md` section 40). The TWA was never published; its notes
below stay for reference. The asset links file serves the native app's App Links.

## In this repository

| Piece                                                 | File                                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Names, package, colours, worker and offline addresses | `lib/pwa.ts`                                                                               |
| Web app manifest (`/manifest.webmanifest`)            | `app/manifest.ts`                                                                          |
| Icons (192/512, maskable, shortcut icons)             | `public/icons/`, drawn by `node scripts/pwa/icons.ts`                                      |
| Screenshots for the install dialog and the stores     | `public/screenshots/`, taken from the live shop by `node scripts/pwa/screenshots.ts`       |
| Service worker                                        | `public/sw.js`, registered by `components/pwa/service-worker.tsx` (production builds only) |
| Offline page (`/offline`)                             | `lib/offline-page.ts`, served by `app/offline/route.ts`                                    |
| Digital Asset Links                                   | `public/.well-known/assetlinks.json`                                                       |
| Universal links (the iOS app)                         | `app/.well-known/apple-app-site-association/route.ts`, `lib/server/app-links.ts`           |
| Headers for the worker and the asset links            | `next.config.mjs`                                                                          |
| Privacy policy (Google Play requires one)             | `app/privacy-policy/`, `lib/privacy-policy.ts`                                             |
| Tests                                                 | `lib/__tests__/pwa.test.ts`, `e2e/pwa.spec.ts`                                             |

### The service worker

- **Pages** always come from the network: prices, stock and accounts are live. If a page can't
  load at all (no connection), the worker shows `/offline` instead. That page has the shop's phone
  and WhatsApp, and it reloads itself when the connection returns. The worker never keeps a page.
- **Kept on the phone:** the build's files (`/_next/static`, cache-first, since they are named by
  their content), the app's icons, and product photos from Cloudinary (stale-while-revalidate, the
  newest 150 photos).
- **Never touched:** the API, the admin, the cart, checkout, login, register, the password pages,
  orders, order confirmation, the wishlist, Next's page data (RSC), non-GET requests and every
  other site, such as the Meta Pixel.
- **Updates:** `next.config.mjs` puts the build's commit in `NEXT_PUBLIC_APP_BUILD`, and the worker
  is registered as `/sw.js?v=<build>`. Each deployment installs a new worker, which deletes the
  previous one's caches. `/sw.js` is served with `Cache-Control: no-store` and its own CSP, which
  only allows the site itself and Cloudinary.
- **e2e:** Playwright blocks the worker (`serviceWorkers: 'block'` in `playwright.config.ts`), so
  `page.route` behaves as before, except in `e2e/pwa.spec.ts` and `e2e/console.spec.ts`, where it
  runs as in a customer's browser.

## The Android app

### What is kept outside the repository

The Android project is in a folder next to this repository:
`<android project folder>` (TODO(BDH): create it with Bubblewrap when the app is first built). It holds:

- `bdh-upload.keystore`: the **upload key**, alias `bdh`.
- `KEYSTORE-PASSWORDS-KEEP-SAFE.txt`: the key's passwords and fingerprint.
- `twa-manifest.json`: the app's settings, read by Bubblewrap.
- The generated Gradle project, and the builds (`.aab` for Play, `.apk` for testing).

**Never commit the keystore or the passwords.** Back them up somewhere private. Without them no
update to the app can be signed: Google can reset a lost upload key, but only after a support
request.

### Digital Asset Links (App Links)

The file serves the native app (see the top of this page): Android opens the shop's links in the app
(App Links) only when `https://www.example.com/.well-known/assetlinks.json` lists the SHA-256
fingerprint of the certificate that signed the installed app. It is `[]` until the app's first
build. Two certificates are involved:

1. **The upload key.** EAS makes it at the first Android build and signs the builds you install for
   testing and the ones you upload: `eas credentials -p android` shows its SHA-256.
2. **Google Play's app signing key.** Play re-signs the app with its own key before it reaches
   phones, so **after the first upload** add that key's fingerprint as well:
   - In Play Console, open the app → **Test and release → App integrity → App signing**.
   - Copy the **SHA-256 certificate fingerprint** of the **App signing key certificate**.

Both go in `public/.well-known/assetlinks.json`, in the `AA:BB:…` form (they are public, so they are
committed), then merge and deploy:

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "pk.bdh.app",
      "sha256_cert_fingerprints": ["<upload key SHA-256>", "<app signing key SHA-256>"]
    }
  }
]
```

Check it at
`https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://www.example.com&relation=delegate_permission/common.handle_all_urls`.
`e2e/pwa.spec.ts` checks every entry's shape. Until then, the shop's links open in the browser; the
app still works. iOS reads its own file, `/.well-known/apple-app-site-association`, built from
`APPLE_TEAM_ID` (`docs/PRODUCTION_DEPLOYMENT_GUIDE.md` section 40).

### Building a new version

You need JDK 17 (Bubblewrap refuses other versions; this machine has Amazon Corretto 17) and the
Android SDK (command-line tools, `build-tools;36.1.0`, `platforms;android-36`, `platform-tools`).
Both are installed under `<toolchain folder>`, with Bubblewrap 1.27.0
in its `bubblewrap/` folder. They are reached through the link `~/android-toolchain`, because
Bubblewrap can't use paths with spaces. `~/.bubblewrap/config.json` points Bubblewrap to them.
Bubblewrap looks for `bin/` at the SDK's top, so `android-sdk/bin` links to
`cmdline-tools/latest/bin`.

```bash
cd ~/bdh-android                   # a link to the project folder above
T=~/android-toolchain
# Everything Gradle and Android download goes to the big drive, not the home folder.
export JAVA_HOME=$T/jdk17 ANDROID_HOME=$T/android-sdk GRADLE_USER_HOME=$T/gradle ANDROID_USER_HOME=$T/dot-android
BW=$T/bubblewrap/node_modules/.bin/bubblewrap
# 1. Raise the version: in twa-manifest.json, add 1 to appVersionCode (Play refuses a code it has
#    seen) and set appVersion (e.g. "1.0.1"). Or let Bubblewrap do both:
$BW update --appVersionName 1.0.1
# 2. Build the signed .aab and .apk (the passwords from KEYSTORE-PASSWORDS-KEEP-SAFE.txt):
BUBBLEWRAP_KEYSTORE_PASSWORD='…' BUBBLEWRAP_KEY_PASSWORD='…' $BW build --skipPwaValidation
```

`update` downloads the icons again from the live manifest, so deploy any change to
`app/manifest.ts` or `public/icons/` first. The outputs are `app-release-bundle.aab` (upload it to
Play) and `app-release-signed.apk` (install it on a phone to test). `minSdkVersion` is 24
(Android 7.0): the Android Browser Helper library refuses anything lower.
