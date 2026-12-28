# W7: the app's parity decisions in `docs/APP`, and `TESTING.md` without `adb reverse`

## Why

While the app was brought to parity with the website (bdh-app A3 to A7b), six decisions were recorded "for the
docs follow-up". W5 (`84a090d`, "docs/APP as built") did not take them in, so `docs/APP` still describes the
older plan in those places. The app's snapshot (bdh-app A10, PR #19) lists them in `docs/spec/SOURCE.md` as
"App decisions the snapshot does not describe yet". This change writes them into `docs/APP`, so the snapshot
needs no such list.

`TESTING.md` (outside `docs/APP`) still tells an Android phone to use USB and `adb reverse`. Since
21 November 2026 phones use Wi-Fi only (`docs/APP/STACK_AND_PLAN.md` "Start the build", bdh-app README "Run
on an Android phone over Wi-Fi").

## Change

Documentation only. Each statement is checked against the app's code at bdh-app `main` `a783215`.

1. **Help: the website's seven rows** (bdh-app `docs/plans/help-info-parity.md`; `src/navigation/links.ts`
   `HELP_PAGES`): How to order, Track your order, FAQ, Shipping policy, Return & refund policy, Privacy
   policy, Terms & conditions, in the website footer's order and words, each opening the website page in the
   in-app browser. They replace the four rows in:
   - SCREENS_AND_FLOWS: the sitemap, Account (logged out; logged in says "as above"), Contact and Help;
   - FEATURES "Wishlist, help and info": the help pages row;
   - TEST_PLAN: the "Account links" row.
     The Home footer's Help column shows the same seven (SCREENS_AND_FLOWS Home).
2. **The profile card shows the name and contact only** (bdh-app `docs/plans/account-parity.md`): FEATURES
   "Profile shown" drops the address (design 28 and the website's account menu don't show it; the API still
   returns it). SCREENS_AND_FLOWS Account already says "name and contact details".
3. **The category filter works in place** (bdh-app `docs/plans/catalog-filters.md`): SCREENS_AND_FLOWS, list
   screen "Filters": a category chosen in the Filters sheet filters this list, in the Search tab; the
   website's `/products` category pills open the category's page (and `/products?category=` redirects there).
   The products listed are the same.
4. **The catalog's words** (bdh-app `docs/plans/catalog-text.md`): SCREENS_AND_FLOWS:
   - Categories: the header "Categories" and the lead "Pick a category to see its products.";
   - Brands: the header "Brands" with the count, and the lead "The brands Bharawan Di Hatti sells. Open one to
     see its products by category." (it shows while loading too);
   - the list screen: the header keeps the screen's name (the website's page headings are for search
     engines); the leads (all products, a brand's description or its fallback); the Filters sheet's "Filter by
     category" (first chip "All products") and "Filter by brand" with the "All brands" link; a brand's "{brand}
     by category" chips with "All categories" and the brand's total; the count line "Showing {n} product(s)";
   - Home: the category tiles keep the app's own tile (white, the kind's drawing in a square of its tint), not
     the website's pastel tile.
     Where the designs' words differ from the website's, the website's are used (one sentence, where the
     designs are introduced in SCREENS_AND_FLOWS "Screens").
5. **A guest's details are remembered on the phone** (bdh-app `docs/plans/cart-checkout-parity.md`;
   `src/checkout/guestDetails.ts`):
   - SCREENS_AND_FLOWS Checkout "Your details", Guest: after an order the name, phone, email, address and the
     city last chosen fill the form next time; "Not you? Clear saved details" forgets them;
   - DATA_AND_SECURITY "Mobile authentication" (next to the guest order tokens): kept in
     `expo-secure-store` (key `guestCheckout`, `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), never in the cache, sent
     only to the website (with the order, and the city with the price quote); on iOS secure-store data can
     outlive an uninstall; the website keeps the same in the browser's `localStorage`.
6. **A guest's order is held in memory only** (bdh-app `docs/plans/orders-parity.md`): NON_FUNCTIONAL "What is
   cached": a row for a guest's order (confirmation and details): never persisted, because it holds their
   name, phone and address; after a restart its confirmation needs a connection.
7. **`TESTING.md`**: the Android phone line says Wi-Fi (`http://<computer LAN IP>:3100`, bdh-app `npm run
lan:env` and `npm run api:lan`), with no USB and no `adb reverse`.

Not changed: `openapi.yaml` and `design/`; no heading is renamed, so every anchor still resolves.

## Tests

- `./run-tests.sh` (Jest, pgTAP, ESLint, the parity harness, the CI scripts), `npm run build`, the format
  check on the changed files, gitleaks.
- Every relative link and anchor in `docs/APP` resolves (the scratchpad `linkcheck.mjs` A10 used); no heading
  changed (`grep '^#'` before and after).
- Each new statement has its source in the app's code (the plan's item, a file and line).
- The full end-to-end suite (label `run-e2e`) and every required check on the pull request; the Deploy watched
  to the end after the merge.
- Afterwards, bdh-app takes a new snapshot (A11): `docs/spec` equals this commit's `docs/APP`, and its
  `SOURCE.md` drops the "App decisions" list.

## Plan review (28 December 2026)

An independent read-only review checked every statement against the app's code and the website's: the seven
Help rows and their order, the profile card, the category filter in place (and the website's
`/products?category=` redirect, `app/products/page.tsx`), the catalog words and leads, Home's tiles, the guest
details' key and keychain class, the Wi-Fi date. Nothing parses `docs/APP` in CI except Prettier on the changed
files. No blocker. What changes:

1. **Order confirmation's offline state** (SCREENS_AND_FLOWS "Order confirmation", States) says an order opened
   before shows from the cache. That holds for a customer's order only; a guest's needs a connection after a
   restart. It is corrected with item 6.
2. **The Home footer** is not in SCREENS_AND_FLOWS' Home order. A bullet is added: Shop, Help (the seven, then
   Contact), Contact and Our locations, as the website's footer (`components/ink/footer.tsx`).
3. **"The website's words win"** needs "except the screens' headers", which keep the screen names. It goes in
   SCREENS_AND_FLOWS "Screens", after "Product pictures", as its own short section "Words on screen (as built)".
4. **`TESTING.md`**: `api:lan` and `PARITY_NEXT_HOST=0.0.0.0` are alternatives, not steps to combine (the
   forwarder exits when the port is taken). One sentence covers a physical phone, Android or iPhone, either way;
   trusted network only. It is the only file outside `docs/APP` (and historical plans) that still names `adb
reverse`.
5. **Smaller points taken in:**
   - Item 3: on a Category page, another category in the sheet opens that category's page instead; the
     sitemap's `/products` line gains `category=`.
   - Item 4: a category's lead (its description or the fallback); "Showing {n}" counts the products shown so
     far, once the list's own answer is in.
   - Item 5: also FEATURES "Checkout" and NON_FUNCTIONAL "Secrets"; logout keeps the remembered details (it
     removes the session keys only), stated in DATA_AND_SECURITY's Logout; "sent only to the shop's API" (a
     pickup order remembers the address and city but doesn't send them).
   - Item 6: a guest has no order details screen, so "a guest's order confirmation"; the in-memory copy also
     goes about 5 minutes after the screen closes (TanStack Query's default `gcTime`).
   - FEATURES' help row gains the website sources `app/track`, `app/shipping-policy`, `app/terms`.
     `design/DESIGN_HANDOFF.md` and `design/COVERAGE.md` keep their four help links as the designs' record (the
     `design/` folder is not changed).
   - The banner at the top of each file (not READINESS_AUDIT, which is historical) says "W1 to W7", and that
     the app's A10 brought its README and state up to date. New text is marked "as built", not "decided".
   - TEST_PLAN: the guest checkout row gains the remembered details, and the scoped search row the in-place
     category.
   - The link check is the scratchpad script A10 used (`linkcheck.mjs`, GitHub's anchor rules), not a script
     of the app.

Approved with these changes.

## Run

- `./run-tests.sh`: the first run failed two pgTAP assertions ("older orders have none", "older orders count
  no attempts"), which expect the seeded orders only. The local database held orders that bdh-app's `npm run
push:check` had placed and never reset (bdh-app's `e2e:api` resets at its end; `push:check` doesn't). After
  `supabase db reset` (the local test database, back to `supabase/seed.sql`) every step passed: TypeScript,
  Jest 1148, the parity harness, the CI scripts, pgTAP, ESLint. CI always starts from a fresh database. The
  root cause is fixed in bdh-app's next change: `push:check` resets the stack at its end.
- `npm run build`: passes.

## After the code review

An independent review of the whole diff checked every new sentence against the app's code and the website's
(the quoted strings, the footer, the leads, the redirect, the guest details, the cache row, the banners,
`TESTING.md`, the anchors, the commits). No blocker. Fixed:

1. **A brand's page** has no category or brand chips in its Filters sheet; its categories are the "{brand} by
   category" chips, which filter in place as on the website. The in-place sentence is about all products.
2. "Words on screen" moved above the paragraph that leads into the screens, and scoped to the catalog screens.
3. DATA_AND_SECURITY's Logout also keeps the wishlist and the guest order tokens; the uninstall note cites the
   plan that says it.
4. TEST_PLAN marks the two additions "Jest today, not yet in the flow" (the Maestro flows don't check them).
5. `TESTING.md`: "by default" on `127.0.0.1`, and the first way names the port (`PARITY_NEXT_PORT=3100`).
6. This plan's Tests section names the link check it used.

## After the repositories went public (28 December 2026)

The owner made the repository public the same day. On this pull request two checks then failed:

1. **Dependency review**: "Dependency review is not supported on this repository. Please ensure that
   Dependency graph is enabled". The workflow picks GitHub's own review for a public repository, and that
   review needs the dependency graph, which is off (a repository setting, the owner's; `docs/CI.md` already
   lists it). The job now asks first whether the graph is on, with the comparison GitHub's review itself makes (`dependency-graph/compare/<base>...<head>`, 403 while the graph is off; another failure gets its own warning). If
   it is off, the job runs `scripts/ci/check-dependencies.ts` with a warning. Those are the same two rules, and
   that script was the check this repository always ran while it was private. So nothing is weaker than before;
   GitHub's review comes back by itself once the graph is on. The comparison was tried by hand: this repository answers 403, a
   public repository with the graph on (`cli/cli`) answers 200. (A first version asked the SBOM export, which
   GitHub retired on 13 November 2026; the review caught it.)
2. **Full end-to-end tests**: `supabase start` failed with "failed to bind host port 0.0.0.0:56422/tcp:
   address already in use", although the job reserves 56420–56429 first (`fe9cfb8`; `ci.yml` since
   `2fa7f8c`). It is the error the reservation exists for, and the first since it (one in the last 60 runs; the
   same runner image passed the full suite the night before). The likely cause: a connection the runner opened
   before the reservation step (it downloads the actions first) already held 56422, and a reservation does not
   take back a port in use. The push of this fix runs the suite again (attempt 1). The lasting fix, ports
   outside Linux's ephemeral range (32768–60999), is the next change (W8), so nothing the kernel hands out can
   hold them.
