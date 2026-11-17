# Google Maps: maps, place search, road distances

The delivery-location maps (checkout, admin phone orders, Settings → the shop and its delivery area), the checkout's place search and the road distances behind distance-based delivery charges all use Google Maps Platform. Prices and limits below were read on Google's pages on 18 November 2026; check them again before relying on them.

## What uses what

| Feature                                    | Google API                                    | Called from                  | Key                                                                  | Code                                                           |
| ------------------------------------------ | --------------------------------------------- | ---------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------- |
| The maps (pin, shop, delivery area circle) | Maps JavaScript API, Advanced Markers         | the browser                  | `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` + `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | `lib/client/google-maps.ts`, `components/ink/location-map.tsx` |
| Place search at checkout                   | Places API (New): Autocomplete, Place Details | the server (`/api/places/*`) | `GOOGLE_MAPS_SERVER_API_KEY`                                         | `lib/server/places.ts`                                         |
| Road distance shop → pin                   | Routes API: `computeRoutes`                   | the server                   | `GOOGLE_MAPS_SERVER_API_KEY`                                         | `lib/server/road-distance.ts`                                  |

Without the browser key the map says it couldn't load: customers still use their current location or typed coordinates, or order without a pin and the shop confirms the delivery charge. Without the server key the search box is hidden and distances are measured in a straight line from the shop (the order records `distanceSource: straight`).

## Setting it up (Google Cloud console, the shop's own account)

1. Create a project for the shop, and turn on billing for it (a card is needed even inside the free usage). Use the shop's Google account, never another business's.
2. **APIs & Services → Library**: enable **Maps JavaScript API**, **Places API (New)** and **Routes API**.
3. **Credentials → Create credentials → API key**, twice:
   - **Browser key** → `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`. Application restriction: _Websites_, with `https://<the shop's domain>/*`, `https://www.<the shop's domain>/*` and, for previews, `https://*-<team>.vercel.app/*`; for local work, a separate key with `http://localhost:3000/*`. API restriction: Maps JavaScript API only. It is visible in the pages by design: the restrictions are what protect it.
   - **Server key** → `GOOGLE_MAPS_SERVER_API_KEY` (secret, server-only). Application restriction: none (Vercel's servers have no fixed address). API restriction: Places API (New) and Routes API only.
4. **Map Management → Create Map ID** (JavaScript, vector) → `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`. Advanced Markers need a Map ID; unset, the site uses Google's `DEMO_MAP_ID`, which is for trying things out only.
5. **Billing → Budgets & alerts**: a monthly budget (for example US$10) with alerts at 50%, 90% and 100%. **APIs & Services → each API → Quotas**: optionally cap daily requests (for example 1,000 a day for Routes and Places) so a bug or abuse can't run up a bill.
6. Locally: put the three values in `.env.local`. On Vercel (Production; Preview with a preview-restricted browser key): the same three. The two `NEXT_PUBLIC_` values are built into the pages, so rerun the Deploy workflow after changing them.

## What it costs

Since 1 March 2025 Google gives a free monthly usage cap per SKU instead of the old US$200 credit (Essentials SKUs: 10,000 a month; caps reset on the 1st, Pacific time, and count across the billing account's projects).

| Use                                                                | SKU (tier)                                                                                                                                                                        | Free a month | Then, per 1,000 |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | --------------- |
| A map shown (checkout, Settings, phone orders)                     | Dynamic Maps (Essentials); a Map ID and Advanced Markers add nothing                                                                                                              | 10,000 loads | US$7.00         |
| Place search typing                                                | Autocomplete Session Usage (Essentials), with session tokens                                                                                                                      | unlimited    | free            |
| Picking a place                                                    | Place Details Essentials: the field mask `id,formattedAddress,location,addressComponents` stays Essentials (adding `displayName` would make it Pro)                               | 10,000       | US$5.00         |
| Searches abandoned without a pick (first 12 requests of a session) | Autocomplete Requests (Essentials)                                                                                                                                                | 10,000       | US$2.83         |
| Road distance                                                      | Compute Routes Essentials: car, `TRAFFIC_UNAWARE`, field mask `routes.distanceMeters` only. Traffic-aware routing would be Pro; two-wheeler routes Enterprise (1,000 free, US$15) | 10,000       | US$5.00         |

The server caches each shop-to-pin distance for a day, and cart quotes at a pin are rate-limited (`lib/server/rate-limit.ts`), so a customer moving the pin around doesn't cost a request per move once a distance is known. A shop of this size should stay inside the free caps.

## Rules the code follows

- Routes: `POST https://routes.googleapis.com/directions/v2:computeRoutes`, headers `X-Goog-Api-Key` and `X-Goog-FieldMask: routes.distanceMeters` (the field mask is mandatory). No route comes back as a response without `routes`; a route of 0 m comes back without `distanceMeters`. Any error is "failed" and the straight line is priced; nothing is guessed.
- Maps JavaScript API: loaded once with `@googlemaps/js-api-loader` (`setOptions` + `importLibrary('maps' | 'marker')`, weekly channel). `window.gm_authFailure` (a key Google refuses, at load or later), a blocked script and a 15-second timeout all end in "The map couldn't load".
- Pins are Advanced Markers (`google.maps.Marker` is deprecated since February 2024), draggable (`gmpDraggable`, `gmp-dragend`). Inline the map uses `gestureHandling: 'cooperative'`; expanded, `'greedy'`.
- Attribution: the maps show Google's own. The place-search suggestions, shown outside a map, carry the text "Google Maps" (allowed where the logo doesn't fit), untranslated.
- Caching: only the distance in km is cached (a day); place details aren't stored beyond the order's own pin and address, which the customer chose.
- CSP (`next.config.mjs`): Google's allowlist hosts (`*.googleapis.com`, `*.gstatic.com`, `*.google.com`, `*.ggpht.com`, `*.googleusercontent.com`), `blob:` scripts and workers, Google Fonts. Google's guide also lists `'unsafe-eval'`; production leaves it out (`docs/SECURITY_AUDIT.md` S4). If the live map logs a CSP error about `eval`, that is the place to decide.

## Tests

- Jest: `lib/server/__tests__/road-distance.test.ts` (request shape, no route, failures, cache), `places.test.ts`.
- The test stack's mocks answer Routes and Places (`scripts/parity/lib/mock-routes.ts`: the road is the straight line × 1.3; one pin fails, one has no route).
- Playwright: the browser's Maps script is answered by `e2e/fake-google-maps.js` (`stubGoogleMaps(page)`; `blockGoogleMaps(page)` and `{ authFailure: true }` for the failure paths). It is a stand-in, not Google's map: a change to how the map is used is checked by hand with the real keys too (zoom, tap, drag, expand, the circle, a clean console).

## Troubleshooting

The browser console names Google's error:

- `RefererNotAllowedMapError`: the browser key's website restrictions don't include this address.
- `ApiNotActivatedMapError`: the Maps JavaScript API isn't enabled on the key's project.
- `BillingNotEnabledMapError`: no billing on the project.
- `InvalidKeyMapError` / `MissingKeyMapError`: the key is wrong or not set (it is built in: redeploy after setting it).

On the server, "Road distance failed: Google Routes 403 PERMISSION_DENIED" means the Routes API isn't enabled or the server key isn't allowed to call it; "429 RESOURCE_EXHAUSTED" a quota.
