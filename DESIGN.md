# DESIGN.md — "Emerald & Mint"

The design system for the Bharawan Di Hatti storefront and its admin panel. The reference is the
approved colour board `design-concepts/homepage/color-scheme-04-emerald-mint.png` (also in
`design-previews/color-schemes/`, scheme `04-emerald-mint` in `source/schemes.js`): the marketplace
layout of concept 04 · Teal Market (`design-concepts/homepage/`) in the Emerald & Mint palette. It
replaced the Steel Blue & Slate palette (`homepage-06-steel-blue.png`) and changed colours only. This
file is the source of truth for the implementation. Values marked **(derived)** are not in the
mockup: they fill the gaps it leaves (other pages, hover and focus states) and
stay as quiet as the rest of the system.

Status: applied to the whole site: the storefront (home, product list, category and product pages,
cart, checkout, orders, order confirmation, contact, the account pages, 404) and the admin panel.
The mockup draws the home page only; the other pages keep their layouts and are built from its
tokens and components. The storefront now wears the pastel skin (§12) over these tokens; the admin
keeps Emerald & Mint as this file describes it.

---

## 1. Principles

- **A neighbourhood shop, laid out like a marketplace.** An emerald header with a wide search, a
  category list beside a banner, a trust row, product rails and panels, a deep emerald footer.
  Customers know the pattern from the big shops, so the store feels familiar and easy to scan.
- **Fresh and calm.** Emerald for what you act on, deep emerald for the frame, mint-tinted whites
  for the page and mint tags for deals. The green also echoes WhatsApp, the shop's main ordering
  channel. No warm colours in the brand; warm tints survive only where they carry a meaning (an
  order that is pending, low stock, an error).
- **Flat and bordered.** White panels on a mint-grey page, separated by 1px hairlines. The only shadow
  is under the banner's photo collage.
- **Legible first.** Inter at 15px for UI and body text, Poppins for headings and prices, 44px+
  touch targets, AA contrast in both themes.

---

## 2. Color

### Core

| Token (Tailwind) | Day                 | Used for                                                                |
| ---------------- | ------------------- | ----------------------------------------------------------------------- |
| `ink`            | `#0F1D19`           | Primary text and headings                                               |
| `ink-soft`       | `#2F403A`           | Body copy, inactive controls, category names                            |
| `ink-muted`      | `#46574F`           | Secondary text: categories on cards, meta, counts, struck prices, hints |
| `paper`          | `#F0F5F3`           | Page background; quiet wells (filter panels, category tiles on phones)  |
| `surface`        | `#FFFFFF`           | Panels, cards, inputs, dialogs                                          |
| `well`           | `#F7FAF9`           | Product image backgrounds                                               |
| `paper-hover`    | `#EAF3EF` (derived) | Hover background of controls, menu items and table rows                 |
| `line`           | `#DFE8E4`           | 1px borders of panels, cards and rows                                   |
| `line-strong`    | `#C5D3CD`           | 1.5px borders of controls: inputs, inactive pills and options           |
| `chevron`        | `#8FA39B`           | The category list's chevrons                                            |

### Brand

| Token                                                | Day                                           | Used for                                                                                                           |
| ---------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `brand`                                              | `#047857`                                     | The header bar, solid buttons, pressed pills and options, the admin's active menu item, icons in the category list |
| `brand-hover`                                        | `#03694C` (derived)                           | Hover of `brand` fills                                                                                             |
| `on-brand` / `on-brand-muted`                        | `#FFFFFF` / `#D1FAE5`                         | Text and icons on `brand`; the header's small labels                                                               |
| `brand-strong`                                       | `#065F46`                                     | Links, discounted prices, "Save ₨X", text on tints, the focus ring                                                 |
| `brand-deep`                                         | `#064E3B`                                     | The utility bar and the footer                                                                                     |
| `on-deep` / `on-deep-muted` / `on-deep-icon`         | `#D1FAE5` / `#C6EBDD` / `#6EE7B7`             | Text, links and icons on `brand-deep`                                                                              |
| `highlight` / `highlight-hover`                      | `#6EE7B7` / `#4ADE9E` (derived)               | Mint tags: the card's `-N%`, the deal card's "Featured", the featured pill                                         |
| `highlight-bright`                                   | `#A7F3D0`                                     | The cart count, the hover of white buttons on dark fills                                                           |
| `on-highlight`                                       | `#022C22`                                     | Text on the mint tags, and on white buttons on the banner                                                          |
| `tint-brand` / `tint-brand-line`                     | `#ECFDF5` / `#D1FAE5`                         | The WhatsApp band and promo, icon circles, the category list's hover                                               |
| `banner-1` / `banner-2` / `banner-3` / `banner-glow` | `#065F46` / `#046E50` / `#0E6D65` / `#6EE7B7` | The home banner's gradient and the glow behind its collage (utility `bg-banner`)                                   |
| `sale` / `sale-hover`                                | `#B23A2E` / `#9A3127`                         | Errors and destructive actions only (a discount is `brand-strong`, not red)                                        |
| `scrim`                                              | `#0B1512`                                     | Dialog and sheet backdrops, at 50%                                                                                 |

The name `highlight` is kept from the previous systems, with mint values: shadcn already owns
`accent`.

### Light only

The site has no dark mode: it stays light whatever the device is set to (`e2e/light-only.spec.ts`).
Tailwind's own `dark:` variant follows the device's setting, so `app/globals.css` redefines it to
never match; don't write `dark:` classes.

Rules, so a skin can recolour the site (the pastel storefront, §12) and every pair stays readable:

- Never `bg-white` or `text-white` on a surface a skin recolours: use `bg-surface`, and
  `text-on-brand` on a `brand` fill. White stays only on fills that are dark in every skin (the
  banner, `brand-deep`) and for the white logo tile and buttons on them.
- Text on a `highlight` tag is always `on-highlight`.
- Borders and hovers come from tokens (`tint-*-line`, `paper-hover`, `brand-hover`,
  `highlight-hover`, `sale-hover`), never hex values in class names.

### shadcn tokens (derived)

`components/ui/*` (shadcn) and older code read shadcn's semantic tokens. They point at the Emerald &
Mint tokens in `app/globals.css` `:root`, so a skin's values switch them too. New code uses the
Emerald & Mint names.

| shadcn token                                          | Emerald & Mint value                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| `background`                                          | `paper`                                                                       |
| `foreground`, `card-foreground`, `popover-foreground` | `ink`                                                                         |
| `card`, `popover`                                     | `surface`                                                                     |
| `primary` / `primary-foreground`                      | `brand` / `on-brand`                                                          |
| `secondary`                                           | `tint-brand`                                                                  |
| `muted`, `accent`                                     | `paper-hover`                                                                 |
| `muted-foreground`                                    | `ink-muted`                                                                   |
| `destructive`                                         | `sale`                                                                        |
| `border` / `input`                                    | `line` / `line-strong`                                                        |
| `ring`                                                | `brand-strong`                                                                |
| `sidebar-*`                                           | `surface`, `brand`, `paper-hover`, `line`, `brand-strong` (the admin sidebar) |
| `chart-1…5`                                           | cool series: `#047857`, `#0E7490`, `#4B57A8`, `#6D4CA8`, `#1D5F8A`            |
| `--radius`                                            | 8px                                                                           |

### Category and status tints

Each category (and each product image without a photo) gets a pair: a pale background and a
saturated stroke for its icon. The six category tints are all cool.

| Tint          | Background | Icon stroke | Category keywords                                                 |
| ------------- | ---------- | ----------- | ----------------------------------------------------------------- |
| `tint-blue`   | `#E7EDF8`  | `#2F5BB7`   | pen, pencil, marker, highlighter, stationery                      |
| `tint-sky`    | `#E3F1FA`  | `#1D5F8A`   | paper, card, notebook, pad, register                              |
| `tint-teal`   | `#E0F2F1`  | `#0F6E66`   | eraser, sharpener, rubber                                         |
| `tint-green`  | `#E3EFE8`  | `#2F7A55`   | file, folder, binder                                              |
| `tint-violet` | `#EEE6F6`  | `#6D4CA8`   | art, craft, colour, paint, clay, brush, crayon, sketch            |
| `tint-stone`  | `#E8EEEB`  | `#46574F`   | office, whiteboard, stapler, glue, tape, geometry, ruler, general |

Names are matched by keyword (`components/ink/kinds.ts`); anything else cycles through the six.

Status tints keep their meaning and are the only warm colours left: `tint-amber` (`#FBF0D6` /
`#8A5F0F`, pending, low stock) and `tint-rose` (`#F9E3E0` / `#B4483D`, out of stock, cancelled,
error notices), with `tint-rose-line`, `tint-green-line` and `tint-blue-line` borders for notices.

---

## 3. Typography

### Families

| Token                         | Family  | Weights            | Fallback                        | Role                                                    |
| ----------------------------- | ------- | ------------------ | ------------------------------- | ------------------------------------------------------- |
| `font-ink` (also `font-sans`) | Inter   | 400, 500, 600, 700 | `'Segoe UI', sans-serif`        | All UI and body text (page default)                     |
| `font-display`                | Poppins | 500, 600, 700      | Inter, `'Segoe UI', sans-serif` | Headings, prices, totals, the wordmark and the logo "N" |

Loaded with `next/font/google` (`components/ink/fonts.ts`) and set on `<html>` in `app/layout.tsx`,
so every page and every portal (dialogs, menus) gets them. Sizes are written as pixel values
(`text-[15px]`) rather than Tailwind's named sizes, which bring their own line heights.

### Scale

| Role                                                                         | Family  | Size (phone → wide) / line-height        | Weight                                                        |
| ---------------------------------------------------------------------------- | ------- | ---------------------------------------- | ------------------------------------------------------------- |
| Home banner H1                                                               | display | 28 → 36 / 1.14, −0.01em                  | 700                                                           |
| Page title (inner pages, form cards)                                         | display | 26 → 30 / 1.15                           | 600                                                           |
| Admin page title                                                             | display | 26 → 28 / 1.15                           | 600                                                           |
| Order confirmation title                                                     | display | 28 → 32 / 1.1                            | 600                                                           |
| Section / panel heading (H2)                                                 | display | 20–22 → 24 (26 for "Visit or call us")   | 600                                                           |
| WhatsApp band heading                                                        | display | 20 → 24 / 1.25                           | 600                                                           |
| Card title (summary panels, dialogs, info cards, promos, shadcn `CardTitle`) | display | 18 / 1.25                                | 600                                                           |
| Category list heading                                                        | display | 18 → 17                                  | 600                                                           |
| Wordmark / logo "N"                                                          | display | 17 → 18 → 21 / 1; 21 → 24                | 700                                                           |
| Product price (card)                                                         | display | 18 → 20                                  | 700                                                           |
| Product price (product page picker)                                          | display | 32; 24 in the quick-add dialog           | 700                                                           |
| Option price (sizes, single / pack)                                          | display | 17                                       | 700                                                           |
| Totals                                                                       | display | 22                                       | 700                                                           |
| Stat figure (admin)                                                          | display | 28 → 30 / 1                              | 600                                                           |
| Product name on a card (H3)                                                  | ink     | 14 → 15 / 1.35, two lines, min-height 40 | 600                                                           |
| Body, inputs, buttons                                                        | ink     | 15 (lead 15 → 16 / 1.55)                 | 400; buttons 700                                              |
| Labels                                                                       | ink     | 15 / 1.3                                 | 700                                                           |
| Small                                                                        | ink     | 13–14                                    | 400–600: header tools, meta, hints, footer chips              |
| Micro                                                                        | ink     | 12–13                                    | 700: tags, cart count, "Save ₨X"; 400: card category (12/500) |

---

## 4. Layout and spacing

- **Container** (`ink-container`): max-width 1272px, centered, 16px side padding, so 1240px of
  content at wide screens.
- **Page**: `paper` background; content sits in white panels, 12px apart on phones and 16px from
  1024px (`mt-3 lg:mt-4`).
- **Bars**: utility bar 36px; header 78px from 1024px (two rows, 128px, on narrower screens, the
  search being the second). The header is sticky, except on screens under 500px tall (a phone on
  its side), where it scrolls away like the utility bar.

| Home section                | Layout                                                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hero grid                   | `258px 1fr 256px` at ≥ 1280 (category list, banner, promos), `258px 1fr` from 1024, stacked below (banner first, then the categories as tiles); gap 12 → 16; 12 → 18 from the top |
| Trust row                   | One white strip, 4 cells from 1024 (2×2 below), 1px `line` dividers                                                                                                               |
| Featured products           | A panel with a rail: 5 cards across from 1024, a sideways-scrolling row of 160px (200px from 640) cards below                                                                     |
| Shop our products (`#shop`) | A panel: title and count with the view toggle and name search, the category pills, the listing, Load more                                                                         |
| WhatsApp band               | A `tint-brand` strip, icon, text and button in a row from 768                                                                                                                     |
| Visit or call us            | H2 and three info cards (one column below 768)                                                                                                                                    |

Panels: `rounded-[12px] border border-line bg-surface`, padding 16/12 (24 from 640) (`panel` in
`components/ink/page-head.tsx`).

---

## 5. Radius, borders, shadow

| Radius                           | Value | Used for                                                             |
| -------------------------------- | ----- | -------------------------------------------------------------------- |
| —                                | 5–6px | Card `-N%` tag, utility chips, promo tags, the footer chips          |
| `rounded-control`                | 8px   | Buttons, inputs, pills, options, steppers, notices, tabs, menu items |
| —                                | 10px  | Product cards, the logo tile                                         |
| `rounded-card` / `rounded-panel` | 12px  | Panels, info cards, dialogs, form cards, the banner, the trust row   |
| —                                | 16px  | The banner's collage cards                                           |
| `rounded-full`                   | 999px | Status pills, "N in cart", the cart count, icon circles              |

| Border              | Used for                                                         |
| ------------------- | ---------------------------------------------------------------- |
| 1px `line`          | Panels, cards, table rows                                        |
| 1.5px `line-strong` | Inputs, inactive pills, options, tabs                            |
| 1.5px `brand`       | Outline buttons, the quantity stepper, pressed pills and options |
| 1.5px `white/40`    | Icon buttons on the emerald header                               |

**Shadow** (`shadow-collage`), the only one in the system: `0 16px 36px rgba(2, 44, 34, 0.35)`,
under the banner's three tilted photo cards.

---

## 6. Icons

Custom inline SVGs on a 24×24 viewBox, `fill: none`, round caps and joins, stroke in a token colour
(`components/ink/icons.tsx` holds the paths).

| Context                            | Size                      | Stroke | Colour                                |
| ---------------------------------- | ------------------------- | ------ | ------------------------------------- |
| Utility bar                        | 15                        | 2      | `on-deep-icon`                        |
| Header search button               | 22                        | 2.2    | white on `on-highlight`               |
| Header tools (account, cart, menu) | 20–22                     | 1.8    | `on-brand`, in a 44px outlined square |
| Category list                      | 20 in a 32–40px square    | 1.7    | `brand`                               |
| Trust row, info cards              | 20–22 in a 36–44px circle | 1.8    | `brand-strong` on `tint-brand`        |
| Card Add to cart                   | 17                        | 2      | `on-brand`                            |
| WhatsApp band / promo              | 30–32 in a 52–72px circle | 1.8    | `on-brand` on `brand`                 |
| Product illustration (no photo)    | 36–76                     | 1.2    | the kind's tint stroke                |

Glyphs: truck, clock, cash, tag, star, WhatsApp bubble, search, cart, user, menu, close, map pin,
phone, chevrons and arrows, and the category glyphs (pen, marker, paper, eraser, folder, palette,
clipboard).

**Utility glyphs (derived).** Glyphs the set doesn't draw (trash, pencil, eye, share, send,
package, filter, log out) come from `lucide-react`, on the same 24px grid with round caps: 18–20px,
stroke 1.8–2, in a token colour. Icon-only buttons carry an `aria-label`.

---

## 7. Components

### Utility bar

`div[data-announcement]`, 36px, `brand-deep`, 13px `on-deep` text. Left, 22px apart, each with a
15px `on-deep-icon` glyph: free delivery from the admin's threshold (or "Cash on delivery available"
while it loads or when free delivery is off), "Same-day delivery" (from 768), "Cash on delivery"
(from 1024). Right (from 768): "WhatsApp orders: <number>" (from 1280), then `nav "Store"` with
How to order (from 1024) and Contact, split by a 16px `white/25` rule. Phones show the
first item only.

### Header

Sticky (not under 500px tall), `brand` bar, 78px from 1024; items 28px apart (12 below 640, so
the logo, cart and menu button share one row from 320px):

- **Logo** (links home).
- **Search** (grows): 48px, white, radius 8, a 2px `highlight` ring on focus. From 1024 it starts
  with a `paper` "Search in" select ("All categories" and the categories). Then the product search
  with suggestions (placeholder "Search pens, paper, files", label "Search products") and a 56px
  "Search" button in `on-highlight`. With a category chosen it searches that category's page
  (`/categories/<slug>?search=…`), otherwise `/products?search=…`. Rendered once; below 1024 it
  wraps to a full-width second row.
- **Tools**, 18px apart, each a 44px outlined icon square (1.5px `white/40`, `white/10` on hover)
  with a two-line label (12px `on-brand-muted` over 14/600 `on-brand`): "Welcome / Log in" or the
  "Account" menu (My orders, Change password, Log out) from 1024, the wishlist (a heart, no label, from 640:
  "Wishlist, N items") and the cart ("N items / Cart", label hidden on phones), each with a 21px
  `highlight-bright` count, and a "Toggle menu" button below 1024.
- **Mobile menu**: a `surface` panel under the bar with Shop all products, Shop by brand, How to
  order, Contact, Cart, Wishlist (with its count: the phone header has no room for the heart) and
  the account links or Log in; 44px rows. It is never taller than the screen below the
  header and scrolls on its own when it would be.

### Logo

`StoreLogo` (`components/ink/logo.tsx`): a 44px-tall tile (40 on phones, at least as wide), radius
10, with "BDH" in 18/900 (16 on phones), 12px from the wordmark — Poppins 21/700 "Bharawan Di Hatti" (18 below
768, 17 below 640) over a 13px subtitle "Kids, Toys & Stationery" (12); all three from `lib/brand.ts`. In the header the tile is
left out below 360px (`markClassName`), where the row has room for the wordmark only. Tones: `brand` and `deep` (a white tile with a
`brand-strong` BDH, white wordmark), on the header and footer; `light` (a `brand` tile with a white
BDH in 15px, a 17px `ink` wordmark on one line, so it fits the sidebar), in the admin. The app icons, favicons, share
image and offline page draw the same mark as strokes (`lib/logo-mark.ts`, `scripts/pwa/icons.ts`).

### Home hero

The home page's sections sit on the page's blue, without panels; their H2s are 22px, 30 from 1024,
weight 900 (`homeHeading` in `components/home/styles.ts`), with a link at the right in
`brand-strong`.

- **Category tiles** (`section` "Shop by category", `components/home/hero.tsx`): from 1024 above the
  banner, below 1024 under it. A grid of tiles, 3 across (6 from 768): each a link with a pastel fill
  in turn (pink, butter, mint, lilac, blue, soft pink), radius 20 (26 from 1024),
  min-height 112 (150), `shadow-card`; a 40px white icon square (52, radius 18), a 30px `white/70`
  arrow circle at the top right (from 640) and the name, 14/800 (17/900), two lines at most, wrapping
  anywhere (a long single word too), so a tile never grows past its column. It lifts 2px on hover.
  Loading shows pulsing tiles; an error shows the error notice with "Try again". No `img` elements:
  the icons are SVG, picked by keyword. The tile is `PastelTile` (`components/ink/pastel-tile.tsx`),
  shared with the `/categories` and `/brands` pages.
  - **The first few only.** Two rows of 6 (12) from 1024; 6 below (two rows of 3, one of 6 from
    768); the page holds at most 12, however many categories the shop has. More than fit and a
    "View all" link (`aria-label` "View all N categories") at the heading's right opens
    `/categories`: every category as the same tiles (2 across, 3 from 480, 4 from 768, 6 from 1024)
    with a "Find a category" field past 12 (`components/ink/tile-directory.tsx`). "Browse all
    products" (to `/products`) sits at the heading's right from 1024, under the tiles below.
- **Brand strip** (`section` "Shop by brand", `components/home/brand-strip.tsx`), right above "Shop
  by category" (at the very top from 1024; under the banner below): the brands with products on sale
  (most products first) as the category filters' white 44px pills, each its logo (28px round,
  Cloudinary-sized) when it has one and its name (cut with an ellipsis, never wider than the
  screen), linking to the brand's page. 4 pills on phones, 6 from 768, 8 from 1024, 10 from 1280
  (`lib/brand-strip.ts`), wrapping, then one "+N more" pill (`brand-strong`, `aria-label` "View all N
  more brands") to `/brands` for the rest. The server renders the first 10 and every width's "+N" pill;
  CSS shows the right ones, so nothing shifts and N is right at every width. No brand with
  products: no section (no heading, no gap). `/brands` keeps the tiles (logo or initial, "N
  products", "Find a brand" past 12).
  - **Pill rows** (the home page's and `/products`' category filters, the brand filters):
    `components/ink/chip-row.tsx`, one scrolling row below 1024 and wrapping from 1024; past 12 pills
    a "+N more" pill shows the rest (then "Show fewer"), the chosen pill always showing.
  - **Product list filters** (`/products`, category and brand pages): the category and brand pill
    rows, the search, then Sort and Price. The chosen filters show as navy pills with a ✕
    ("Category: Pens", "Brand: Dollar", "Search: pen"; `components/ink/active-filters.tsx`) and an
    outline "Clear filters" pill; an empty list says why, with "Clear filters". Below 1024 the search
    comes first with a white "Filters" pill beside it (two sliders, a navy count of the filters
    chosen), the chosen filters under it, and the pill rows, Sort and Price only once it is opened.
- **Banner** (`section`, H1), two thirds of the row from 1280: `pastel-pink`, radius 28 (30 from
  1280), min-height 410, padding 40 (48 sides from 1280). A butter address chip, the H1 (28px, 36
  from 768, 44 from 1280, weight 900) with "in Sahiwal" marked in white on one line, the lead, then
  "Shop products" (butter, a 6px `butter-hover` edge under it, an arrow, to `#shop`) and "Send your
  list on WhatsApp" (white, 2.5px `pastel-pink-line` rim), both 50px; then the return line, "return
  policy" an underlined link to `/return-policy`. At the right a collage of three tilted photo cards
  (white frame, radius 16, `shadow-collage`) from the featured products, then the first products, on
  a white blob; below 768 the collage sits under the text.
- **Promos** (from 1280, the last third, two rows): radius 30, padding 26, navy tags, 22/900
  titles. The WhatsApp card is mint, with a 52px `brand` circle; the deal card lilac: the first
  featured product on sale (else the first featured one), with a "Featured · Save ₨X" tag, its name,
  price, "Shop now" and its photo on white at the bottom right. With nothing featured the second
  card offers free (or same-day) delivery instead.

### Trust row

Four promises as separate badges: Cash on delivery, Same-day delivery, Free delivery from the
threshold (or Fair prices), Order on WhatsApp. Each `white/60` with a 2px white rim, radius 20 (24
from 1024), padding 14 (18); a 36px white square (46, radius 14) with an `ink` glyph, a 15/900
title and a 13px `ink-muted` line; below 420px the square sits above the text.

### Featured rail

`section` "Featured products" on the page's blue: the H2 and "View all" (to `/products`), then up to
eight product cards, two rows of 4 from 1024 (20px apart), a sideways-scrolling row below. Each card
on its own pastel in turn (pink, butter, mint, lilac; `cardFills`). Hidden when nothing is featured.
The admin features a product with "Featured on the home page" in the product form.

### Panel

A white content section: radius 12, 1px `line`, padding 16/12 (24 from 640), heading Poppins
20 → 24/600 (`panel` and `panelHeading` in `components/ink/page-head.tsx`).

### Buttons

| Tone (`inkButton`) | Look                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `solid`            | `brand` fill, `on-brand` text, `brand-hover` on hover                                                                  |
| `outline`          | `surface`, 1.5px `brand`, `brand-strong` text, `tint-brand` on hover                                                   |
| `highlight`        | `highlight` fill, `on-highlight` text                                                                                  |
| `control`          | `surface`, 1.5px `line-strong`, `ink-soft` text, `paper-hover` on hover; pressed (`aria-pressed`) it is the solid look |

| Size           | Height / padding / text |
| -------------- | ----------------------- |
| `card`, `pill` | 44 / 16 / 14            |
| `md`, `band`   | 46 / 20 / 15            |
| `lg`           | 50 / 24 / 15            |
| `xl`           | 52 / 28 / 16            |

All are radius 8, 700 weight, with a 2px `brand-strong` focus outline. shadcn's `Button`
(`components/ui/button.tsx`) carries the same recipes **(derived)**: `default` = solid, `outline`,
`secondary` = control, `destructive` = `sale` fill with `surface` text, `ghost` = transparent with
the hover background, `link` = underlined text. Sizes: `default` 46px, `sm` 40px, `lg` 52px, `icon`
44px, `icon-sm` 40px, `icon-lg` 46px. In markup that isn't a shadcn component, use `inkButton`.

**Quantity stepper**: 44px, radius 8, 1.5px `brand` outline on `surface`, `brand-strong` 700 text:
− count +.

### Product card

`<article>`, `surface`, 1px `line`, radius 10, overflow hidden, full height.

- **Image**: 4:3, `well` background, the photo covering it (or the kind's tint and illustration).
  A `-N%` `highlight` tag top-left when discounted; "N in cart" (`brand` pill) bottom-left for a
  product bought with a choice; out of stock, a `well/60` veil with an `ink` "Out of stock" label.
  Top-right, above the veil (a sold-out product can be saved too), the wishlist heart
  (`WishlistButton`): a 36px `surface` circle with a 1px `line` border in a 44px target, the heart
  18px `ink-soft` (`sale` on hover), filled `sale` once saved; a toggle (`aria-pressed`, "Save
  {name} to wishlist") whose changes are read out.
- **Body**: padding 10 (12/14 from 640), gap 4: category 12/500 `ink-muted`; the name (14 → 15/600,
  two lines, min-height 40, a link, `brand-strong` on hover); one line of description (13px
  `ink-muted`, from 640, always present so rows line up). A product with several colours then shows
  them (`ColorSwatches`): "N colors", or "Color: **Blue**" once one is picked (12px `ink-muted`,
  the name `ink` 600), over a row of swatches: 26px circles in the colour (a `black/15` border) in
  44px targets, the row pulled out 9px so the first lines up with the text;
  the picked one has a 2px `brand-strong` ring 2px off. Three fit a phone's card and four from 640:
  past that the last place is "+N" (a `line-strong` ring with 12/700 `ink-soft` text), which opens
  the quick-add dialog with every colour. Out of stock the swatches are disabled. One colour, or
  none, shows nothing. Then, at the bottom, 10px apart: the price
  (Poppins 18 → 20/700, `brand-strong` when discounted, the original struck in 13px, "From" and
  "/ pack of N", and "Save ₨X" in 12/700 `brand-strong` on its own line) and the action:
  - **Add to cart**: the solid `card` button, full width, with a cart glyph. A product bought one
    way goes straight into the cart. One with a size, colour or single piece / pack to choose says
    so instead, with no glyph: "Choose size", "Choose color" or "Choose options" (`choiceLabel`),
    and opens the quick-add dialog; for 2 s after adding there it reads "✓ Added to cart". Out of
    stock it is disabled, `paper` with `ink-muted` text. A colour picked on the card counts as
    chosen: a product whose only choice is its colour (`colorOnlyChoice`) then has Add to cart, which
    adds it in that colour (each colour its own cart line, and its own stepper); any other asks only
    for the rest ("Choose size", "Choose options"), and its dialog starts with that colour.
  - **In the cart** (a product bought one way): the quantity stepper takes its place, "− · 2 in
    cart · +"; − at 1 removes the line. A stock limit shows as a 13/700 `sale` line.
- **List layout** **(derived)**: the same card as a row (`layout="list"`): a 96px square image (128
  from 640) with the heart over its top-right corner, category and the "N in cart" pill, the name
  (15 → 16/600), two lines of description (from 640), the colours and the price; the action sits at
  the right (200px) from 640, under the price on phones. Radius 10, padding 12, rows 12px apart.
- **Card or list** **(derived)**: a two-button segmented control ("Show products as": Card view /
  List view, icons only on phones) above every product list. The choice is kept in the
  `product_view` cookie, so the server renders it.

### Product gallery (derived)

The product page's pictures (`ProductGallery`), cover first, then in upload order, in the pink
card's white well (`aspect-square`, radius 20/24), one track at every width so each picture is
fetched once.

- **Track**: the pictures side by side, scroll-snapped; swiped below 1024. Each is a button that
  opens it large ("Zoom: {name}, image 2 of 5"); the mouse still magnifies it in place
  (`ProductImage`'s zoom). Alt text "{name}, image N of M" (just the name for a single picture). The
  cover loads at once (`fetchpriority="high"`), the others lazily; the square well never shifts.
- **Counter** (below 1024, from 2 pictures): "2 / 5", 14/700 `on-brand` on an `ink/75` pill at the
  bottom-right, read out as it changes. A 36px `surface/90` circle with a zoom glyph sits
  bottom-left as the hint.
- **Thumbnails** (from 1024, from 2 pictures): up to five 1:1 buttons under the well, gap 10,
  radius 12, a 2px border: `brand` on the one shown (`aria-current`), clear otherwise
  (`line-strong` on hover); "Show image N of M". The arrow keys, Home and End move along from a
  picture or a thumbnail.
- **Zoom**: shadcn's `Dialog`, nearly the whole screen (900px wide at most from 640): the title
  "{name}, image N of M", the picture `object-contain` on `surface`; a tap or click magnifies it
  2.5× around that spot (drag to look around; pinch works too), another shrinks it. With several
  pictures, 44px round previous / next buttons around "N / M".
- **One picture**: no counter or thumbnails. **None**: the kind's tint and illustration, as before.

### WhatsApp band

A butter strip (`pastel-butter`), radius 24 (30 from 768), padding 24/20
(34/44 from 768), `shadow-card`, a lighter blob behind: a 56px `brand` circle (72 from 768) with the
WhatsApp glyph, the H2 "Short on time? Send us your list and we'll pack it." (20px, 26 from 768, 900) and a line of `ink-soft` text, then a 54px navy "Chat on WhatsApp" pill with the number under it.

### Visit cards

Three info cards (Our store, Store hours, Call or WhatsApp): `surface`, 1px `line`, radius 12,
padding 20 (24 from 1024), gap 12. The title (Poppins 18/600) follows a 40px `tint-brand` circle
with a `brand-strong` glyph. Links are underlined 700 `brand-strong`; the phone number is Poppins
22/700. The hours card lists label / value rows and a 13px `ink-muted` note. The contact page uses
the same cards (`StoreInfoCards`). On the home page (pastel) they are pink, butter and mint, radius
26, padding 26 from 1024, a 52px white icon square (radius 18), 20/900 titles and a 28px phone number.

### Category tile

A link card for a category (the category pages' lists): `surface`, 1px `line`, radius 12, min-height
60, padding 14/18, the name 16/700 (two lines at most) and an 18px `ink-muted` arrow; the border
turns `brand` on hover.

### Quick-add dialog and size picker (derived)

The card's Choose button for a product with a choice, on shadcn's `Dialog` around the product page's
picker (`PurchasePicker`): `surface`, 1px `line`, radius 12, no shadow, over `scrim/50`; max-width
520px centered from 640px, a bottom sheet below it.

- **Head**: a 64px image (radius 8), the name (Poppins 18/600, two lines) over what to choose
  ("Choose a size, a color and single piece or pack", 15px `ink-soft`; a colour picked on the card
  is chosen already, and left out), and the close button.
- **Body** (scrolls): the picker. Nothing is chosen for the customer when there is more than one
  size or colour (a lone one is; single piece is where "Buy as" starts), and until a size is chosen
  the price reads "From" and the stock "Choose a size to see its stock". Sizes and "Buy as" are
  option cards, 2 across (3 from 640), gap 12. The colour disclaimer, when the admin has it on for
  the product, is a 13px `ink-muted` line under the swatches (an info notice on the product page).
- **Size option** (`SizeOption`): a button with `aria-pressed`: radius 8, 1.5px `line-strong`,
  `surface`, padding 12/14; name 16/700, then for "Buy as" a 14px `ink-muted` second line ("1
  piece", "10 pieces"; sizes have none), "Out of stock" in it when disabled, price Poppins 17/700 (`brand-strong` with the original struck when discounted). Pressed: `brand`
  fill and border, `on-brand` text, `on-brand-muted` secondary text. Out of stock: disabled.
  Colours are swatch pills.
- **Foot** (sticky): the stock pill, the stepper and a solid "Add to cart", and "N pieces · ₨X"
  below. Add to cart stays enabled and adds nothing while a size or colour is missing: the error
  notice under the first missing group names every one ("Please select a size and a color…"), and
  their headings turn `sale`.

The product page uses the same picker at page scale (price Poppins 32/700).

### Page head (derived)

The top of every inner storefront page: a `surface` strip with a 1px `line` bottom border. Padding
24 (32 from 1024); a stack, 12px apart, of breadcrumbs or a back link (underlined 15/700
`brand-strong` with an 18px arrow), the H1 (Poppins 26 → 30/600) and an optional lead (15 → 16/1.55
`ink-soft`, max 620px). Optional actions or a count sit at the right from 1024.

### Form card (derived)

Pages that are one form (log in, register, forgot / reset / change password, admin log in): the
`paper` page with a centered `surface` card, max 460px, radius 12, 1px `line`, padding 32/24 (32/32
from 640), stack 24. Title Poppins 26 → 30/600, description 15/1.55 `ink-soft`; an optional footer
below a 1px `line` holds the links to the other forms. The admin log in shows the `light` logo above
the title.

### Forms (derived)

- **Field**: label 15/700 over the control, 8px apart; an optional 14px `ink-muted` hint below.
  Required fields keep their " *" in the label text.
- **Input** (shadcn `Input`): 46px, `surface`, 1.5px `line-strong`, radius 8, padding 0 14, 15px
  `ink` (16px below 640, the header search too: iOS Safari zooms into smaller text on focus),
  placeholder `ink-muted`. Focus: border `brand-strong` and a 2px `brand-strong` ring at 25%.
  File inputs get a 32px `tint-stone` "Choose file" chip.
- **Textarea**: the input look, min-height 112px, padding 12/14, line-height 1.5.
- **Select**: native `<select>`s use `NativeSelect` (the input look, an 18px chevron at the right);
  shadcn's `Select` trigger matches the input.
- **Autofill**: name, email, phone (`tel`, the phone keypad) and address fields carry their
  `autoComplete` tokens, at checkout, registration and on the contact form.
- **Cards** (shadcn `Card`, the checkout and confirmation sections): padding 20/16 below 640,
  24/24 from 640.
- **Password**: `PasswordInput` puts a 44px eye toggle (`aria-label` "Show password",
  `aria-pressed`) inside the input's right edge.
- **Checkbox**: native, 20px, `accent-color: brand`. **Radio**: 20px, 2px ring, `brand` dot.

### Notice (derived)

Form errors and confirmations: radius 8, 1px border, padding 12/16, 15/1.5 `ink` text and a 20px
icon. Error: `tint-rose`, `tint-rose-line` border, `sale` icon (`role="alert"`). Success:
`tint-green`, `tint-green-line`, `tint-green-ink` icon. Info: `tint-blue`, `tint-blue-line`,
`tint-blue-ink`. An error that appears outside the viewport scrolls itself into view, below the
sticky header.

### Pills (derived)

Status labels (`InkPill`): radius 999, padding 5/11, 13/700 `ink` text on a pale tint with an 8px
dot in the tint's stroke, so the text keeps full contrast. Order status: pending `amber`, on the
way `blue`, delivered `green`, cancelled `rose`. Stock: in stock `green`, low `amber`, out `rose`.
Product state: published `green`, draft `stone`; featured and savings use the `highlight` pill
(`on-highlight` text, no dot).

### Choice cards (derived)

Delivery slots at checkout and in the admin's manual order, like the size options: buttons with
`aria-pressed`, two across once the list is 288px wide (a container query; one per row on narrow
phones, where the times would wrap), radius 8, 1.5px `line-strong`, `surface`, padding 12/16; slot
17/700, detail 14px `ink-muted`, day 13/700 `tint-blue-ink`. Pressed: the `brand` fill.

Delivery or pickup at checkout and on the manual order page (`components/ink/delivery-type-picker.tsx`):
two radio cards, one per row, radius 16, 2px `line` on `surface`, padding 16; the chosen one `brand`
border on `tint-green`. A 20px radio (`accent-brand`), the icon (truck, store) `brand-strong`, the title
and its price 16/700 `ink`, the note 15px `ink-soft`. The pickup card opens a `surface` panel (radius
12, padding 12): Outlet 1's name, its address, "Open in Google Maps" (`brand-strong`,
underlined, new tab), the week's opening hours and the pickup note.

The City field (`components/ink/city-picker.tsx`) is a combobox like the admin's category picker
(Popover + Command): a field-height trigger with the chosen "City, Province" (placeholder `ink-muted`)
and a chevron, a "Search cities..." box, each city with its province, the chosen one ticked.

### Summary panel (derived)

Cart, checkout, order confirmation and manual order totals: a `surface` card, radius 12, padding
24 (20 below 640), title Poppins 18/600. Rows label `ink-soft`, value 700; the total in Poppins 22/700. Sticky
112px from the top at ≥ 1024, beside a `minmax(0, 1fr) 380px` grid.

### Cart line (derived)

A `surface` card, radius 12: the product image, the name as a Poppins 16/600 link, size and unit
price, and a remove button with a `sale` trash icon (`aria-label` "Remove …") at the right; below
them, a row of their own (indented under the details from 640) with an outlined quantity stepper
(− · number input · +, 44px buttons) and the line total in Poppins 17/600, so neither is squeezed
beside the name on a narrow phone.

### Wishlist page (derived)

`/wishlist` (`app/wishlist`): the products saved with the heart, in this browser (`lib/client/wishlist.ts`:
guests and customers alike, one entry per product, at most 100, newest first). Page head "Your
wishlist" with "N saved products". Each is the product card's list row as the shop lists it now
(price, colours, Add to cart or the choice to make first), with an availability pill ("In stock"
`green`, "Some sizes out of stock" `amber`, "Out of stock" `stone`) and what it comes in ("Sizes:
A4, A5 · Colors: Red, Blue · Packs of 10", 13px `ink-muted`) under the price, and an outline
"Remove" under the action. A product the shop no longer lists (deleted or hidden) is a muted row
with its saved name and photo, "No longer available" and Remove. Removing shows an info notice with
Undo. Empty: the cart's empty state with a heart in a `tint-rose` square, "Your wishlist is empty"
and "Browse products". The product page has the heart as an outline button under the name: "Add to
wishlist" / "Remove from wishlist".

### Tables (derived)

Admin data tables (`components/ink/table.ts`): inside a card, scrolling sideways within it when
narrow. Header row 14/700 `ink-muted`, 1px `line` rows, 15px cells with 12px padding, row hover
`paper-hover`. Figures in `ink` 700; low stock in `tint-amber-ink`, none in `sale`. Totals below a
2px `line-strong` rule. Row actions are 40px icon buttons, each with an `aria-label`. Filter panels
above a list are `paper` boxes (`inkPanel`), radius 12, 1px `line`, padding 16/20.

### Tabs (derived)

shadcn `Tabs` as a row of 44px controls: radius 8, 1.5px `line-strong`, 14/600 `ink-soft`; the
active tab is the `brand` fill.

### Dialogs (derived)

shadcn `Dialog` and `AlertDialog`: `surface`, 1px `line`, radius 12, padding 24, no shadow, over
`scrim/50`, never taller than the screen less 32px (their content scrolls, e.g. on a phone held
sideways); Poppins 18/600 title, 15px `ink-soft` description; the close button is a 44px quiet
icon button. Destructive confirmations use the `destructive` button. Sheets use the same backdrop.

### Admin (derived)

Always light. Its buttons and button-like accents wear the storefront's palette
(`app/theme-admin.css`, on `AdminShell` and the admin login through `data-admin-skin`): `brand` and
`cta` navy `#1E2A78` with white text (hover `#2A378F`), so solid buttons, pressed pills, the current
menu item and number discs are navy; `brand-strong` cobalt `#2D41A8` (links, outline buttons, focus);
`highlight` butter with navy text; `tint-brand` pink-soft. Everything else (layout, surfaces, text,
lines, status tints) stays Emerald & Mint.

- **Shell** (`AdminShell`, `components/ink/admin.tsx`): a 264px `surface` sidebar from 768: the
  `light` logo (subtitle "Admin panel", linking to the dashboard), the menu in groups (12/700
  uppercase `ink-muted` labels; 44px items, 15/700 `ink-soft` with a 19px icon, `paper-hover` on
  hover, the current one `brand` with `on-brand` text), and at the bottom "Signed in as **name**"
  with the role and an outline "Log out". Stock managers don't see Orders or Settings; only the
  super admin sees Deleted items. Below 768: a sticky 64px `paper` bar with a menu button opening
  the sidebar as a sheet.
- **Page**: `paper`, padding 24/16 (40 from 1024), the content max 1200px (760 for forms),
  sections 32px apart. Title row (`AdminTitle`): back link, Poppins 26 → 28/600 title, 16px
  `ink-soft` lead, actions at the right.
- **Stat tiles** (`StatTile`): `surface` cards, radius 12, padding 24: a 15px `ink-soft` label over
  a Poppins 28 → 30/600 figure, a 52px tint square with an icon at the right; linked tiles turn
  `paper` on hover.
- **Products list** (`/admin/products`): a table from 768, cards below it. Each product's photo
  sits beside its name as a 48px thumbnail (`ProductThumb`): radius 8, 1px `line`, cropped to fill.
  Without an uploaded image it is a dashed `line-strong` `paper` square saying "No image" (12/700
  `ink-muted` under an icon); a photo that fails to load says "Can't load" instead.
- **Product form**: three numbered steps, each a `surface` card headed by a 28px `brand` number
  disc with `on-brand` text, a Poppins 18/600 title and a 14px `ink-muted` lead: ① Basic
  information (name, category, visibility, "Featured on the home page", description, then
  Pictures: "N of 5 pictures", a grid of square tiles (2 across, 3 from 640, 5 from 1024; radius
  12), the cover's with a `brand` "Cover" pill, each with "Set as cover" and Delete (asked first in
  an `AlertDialog`), a progress bar while one uploads and its error on its own tile when it fails,
  and an outline "Add pictures" button for several files at once, off at five); ② Variants (colours; sizes, each a row of Size and Price side by side,
  with Active, Default, move and remove; a size sold only in packs has its Price disabled); ③ Stock
  & pricing (per size: stock, cost, the discounted price, packs). Size codes and SKUs are not in the
  form: saving sends a size's stored ones back (a new size's code is its name). Save, Cancel and
  Delete sit in a sticky `paper` bar at the bottom of the screen.
- **Order page** (`/admin/orders/[id]`): the ordered items on the left and a 360px sticky column of
  cards (Summary, Customer, Delivery address) from 1024; discounted prices in `brand-strong` with
  the original struck.

### Footer

`brand-deep`, 15px `on-deep-muted` text, `grid-cols-[2fr_1fr_1fr_1.2fr]` from 1024 (two across
below, the brand and contact columns full width). Brand column: the `deep` logo, a 1.6 blurb (max
360px) and three chips (13px, 1px `white/25`, radius 6: Cash on delivery, Same-day delivery,
WhatsApp orders). `nav "Shop"` (All products and up to three categories) and `nav "Help"` (How to
order, Contact): Poppins 15/600 `on-deep` h3 titles, links 10px apart (44px rows
on touch screens: below 1024, or any coarse pointer such as a tablet held sideways), white and underlined on hover. Contact column: phone, WhatsApp, directions and a 44px
white "Rate us on Google" button
(`brand-deep` text, a star, `highlight-bright` on hover, opens in a new tab). Under the columns,
above a 1px `white/18` rule, **Our locations**: an h3 and a list of the outlets (`STORE_OUTLETS`,
`lib/store-contact.ts`), one under another on phones and three across from 640, each a pin, the
bazaar's name (600 `on-deep`) and an "Open in Google Maps" link to its pin, in a new tab (named
"Open in Google Maps: <name>" for screen readers). Bottom row above another `white/18` rule: 13px
"© year Bharawan Di Hatti" and "Sahiwal, Pakistan".

---

## 8. States and interaction (derived)

- **Text links** (`inkLink`): 700 `brand-strong`, underlined where links sit in text; nav links are
  not underlined and turn `brand-strong` on hover.
- **Links on `brand-deep`**: hover → white, underlined.
- **Cards and promos** that are links: hover border → `brand`.
- **Solid buttons**: hover `brand-hover`. **Outline**: hover `tint-brand`. **Control / pill / menu
  item / table row**: hover `paper-hover`. **White buttons on dark fills**: hover
  `highlight-bright`.
- **Focus**: `focus-visible` 2px `brand-strong` outline, 2px offset, on every interactive element
  (white on the emerald and deep emerald bars).
- **Disabled**: 50% opacity, no pointer events.
- **Pressed**: pills, size options, delivery slots, the view toggle and the password toggle use
  `aria-pressed`, and the pressed one is the `brand` fill; tabs use `data-state=active`.
- **Photos that fail** to load are dropped, leaving the image's tint and illustration
  (`ProductImage`).
- No lift or scale on hover, and no hover shadows: the system is flat.

---

## 9. Responsive behavior (derived)

Breakpoints are Tailwind's: `sm` 640, `md` 768, `lg` 1024, `xl` 1280. At ≥ 1280 the home page
matches the mockup.

| Area                         | < 640                                                                                                      | 640–1023                                                               | ≥ 1024                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Utility bar                  | First item only                                                                                            | Adds Same-day delivery and Contact from 768                            | All promises and How to order; the WhatsApp number from 1280                               |
| Header                       | Logo (no N mark below 360), cart (no label), menu button in one row; the search as a full-width second row | Adds the wishlist and the cart label                                   | One 78px row: logo, "Search in" + search, account, wishlist, cart                          |
| Home hero                    | Banner (collage under the text), then 6 category tiles 3 across, "View all" for more                       | 6 tiles in a row from 768                                              | Two rows of 6 tiles above the banner; the promos beside it from 1280                       |
| Trust row                    | 2 × 2 (icons above the text below 420)                                                                     | Same                                                                   | 4 across                                                                                   |
| Featured rail                | A sideways row of 160px cards                                                                              | 200px cards                                                            | 5 across                                                                                   |
| Shop section head            | Title and count, then the view toggle and search side by side, then the pills in one scrolling row         | Same                                                                   | Title and count left, the toggle and a 420px search at the right, the pills wrapping below |
| Products                     | 2 columns, gap 10; list view: rows, the action under the price                                             | 2 columns, gap 14 (3 from 768); list rows with the action at the right | 3 columns, 4 at ≥ 1280                                                                     |
| WhatsApp band                | Stacked                                                                                                    | Row from 768                                                           | Row                                                                                        |
| Visit cards                  | 1 column                                                                                                   | 3 columns from 768                                                     | 3 columns                                                                                  |
| Footer                       | Brand block, Shop and Help two across, Contact; Our locations one under another                            | Our locations three across                                             | `2fr 1fr 1fr 1.2fr`; Our locations three across under them                                 |
| Page head                    | H1 26px, padding 24                                                                                        | H1 30px                                                                | Padding 32, actions at the right                                                           |
| Product page                 | Image above the details                                                                                    | Side by side from 768                                                  | Same                                                                                       |
| Cart, checkout, confirmation | Summary panel below the lines / form; cart lines put the stepper and total on their own row                | Same                                                                   | `minmax(0,1fr) 380px`, panel sticky                                                        |
| Form card                    | Full width minus 16px gutters                                                                              | Max 460px, centered                                                    | Same                                                                                       |
| Admin                        | Top bar with a menu button; the sidebar as a sheet; tables scroll inside their card                        | Sidebar from 768                                                       | Same                                                                                       |

Touch targets stay ≥ 44px at every width (text links in a column get vertical padding cancelled by
a negative margin, as `BackLink` does, so the layout doesn't move); nothing scrolls sideways except
the featured rail and the pill row, each inside the page's 16px sides. On a
phone held sideways (under 500px tall) the header scrolls away and dialogs scroll. Button content
never shrinks its icon (`[&_svg]:shrink-0`). `e2e/responsive.spec.ts` checks these at 320–1920 and
in landscape.

---

## 10. Content rules

- **Money** always goes through `lib/currency.ts` (`formatCurrency`), which renders PKR as `₨`
  with no decimals.
- **Pricing** comes from the API (`price`, `sellingPrice`, `hasDiscount`, `savingsAmount`); never
  recompute discounts in the UI beyond what `lib/client/purchase.ts` derives from them.
- **Store contact details and hours** (phone, WhatsApp, address, hours, review link) come from
  `lib/store-contact.ts` on every page that shows them.
- Copy is sentence case across the site ("Shop our products", "Log in", "Add to cart", "Place
  order"); placeholders and messages that come from the API keep their wording.

---

## 11. Implementation map

| What                                                                                                                                         | Where                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour, radius, shadow and font tokens; `ink-container` and `bg-banner` utilities                                                            | `app/globals.css` ("Emerald & Mint" `@theme` block)                                                                                                                                                                                                                                                         |
| shadcn token mapping                                                                                                                         | `app/globals.css` (`:root`)                                                                                                                                                                                                                                                                                 |
| shadcn primitives restyled (Button, Input, Textarea, Label, Card, Badge, Tabs, Dialog, AlertDialog, Sheet, Select, RadioGroup, DropdownMenu) | `components/ui/*.tsx`                                                                                                                                                                                                                                                                                       |
| Fonts                                                                                                                                        | `components/ink/fonts.ts` (`inkFontVariables` on `<html>` in `app/layout.tsx`)                                                                                                                                                                                                                              |
| Icons                                                                                                                                        | `components/ink/icons.tsx`                                                                                                                                                                                                                                                                                  |
| Logo                                                                                                                                         | `components/ink/logo.tsx` (`StoreLogo`)                                                                                                                                                                                                                                                                     |
| Button recipes, text link                                                                                                                    | `components/ink/button.ts` (`inkButton`, `inkLink`)                                                                                                                                                                                                                                                         |
| Category → tint / glyph mapping                                                                                                              | `components/ink/kinds.ts`                                                                                                                                                                                                                                                                                   |
| Storefront frame: utility bar, header (search, tools, menu), main, footer (with Our locations)                                               | `components/ink/store-shell.tsx`, `announcement-bar.tsx`, `header.tsx` (`InkHeader`), `footer.tsx`                                                                                                                                                                                                          |
| Home sections: hero (category list, banner, promos), trust row, featured rail, WhatsApp band, visit cards                                    | `components/home/*.tsx`; the page in `app/page-client.tsx` (featured products from `featuredProducts()` in `lib/server/storefront.ts`)                                                                                                                                                                      |
| Product card (and the `productGrid` / `productListing` classes), category tile, product search field                                         | `components/ink/product-card.tsx`, `category-tile.tsx`, `product-search-field.tsx`                                                                                                                                                                                                                          |
| Product gallery (the product page's pictures, thumbnails, counter, zoom); admin Pictures                                                     | `components/ink/product-gallery.tsx`; `components/admin/product-images.tsx`                                                                                                                                                                                                                                 |
| Quick-add dialog, the picker it shares with the product page, size option, quantity stepper, product image                                   | `components/ink/options-dialog.tsx`, `purchase-picker.tsx`, `size-option.tsx`, `quantity-stepper.tsx`, `product-image.tsx`                                                                                                                                                                                  |
| What is preselected, prices, stock and cart lines of a product's variants                                                                    | `lib/client/purchase.ts` (`startingChoice`, `listingPrice`, `unitsAvailable`, `cartItemFor`)                                                                                                                                                                                                                |
| Page head, back link, panel and section headings                                                                                             | `components/ink/page-head.tsx`                                                                                                                                                                                                                                                                              |
| Form card, form fields, notice, pills                                                                                                        | `components/ink/form-card.tsx`, `form.tsx`, `notice.tsx`, `pill.tsx`                                                                                                                                                                                                                                        |
| Delivery slot picker                                                                                                                         | `components/ink/delivery-slots.tsx`                                                                                                                                                                                                                                                                         |
| Admin shell, sidebar, title, stat tile, pagination                                                                                           | `components/ink/admin.tsx`                                                                                                                                                                                                                                                                                  |
| Table and filter-panel classes                                                                                                               | `components/ink/table.ts`                                                                                                                                                                                                                                                                                   |
| Admin product form                                                                                                                           | `components/admin/product-form.tsx` (state and checks in `lib/client/product-form.ts`)                                                                                                                                                                                                                      |
| Admin order page                                                                                                                             | `app/admin/orders/[id]/page.tsx` (labels in `lib/client/orders.ts`)                                                                                                                                                                                                                                         |
| Cart storage helpers used by the product card, picker and cart page                                                                          | `lib/client/cart.ts`                                                                                                                                                                                                                                                                                        |
| Card or list view: the cookie, the shared hook, the toggle                                                                                   | `lib/product-view.ts`, `hooks/use-product-view.ts`, `components/ink/view-toggle.tsx`                                                                                                                                                                                                                        |
| Brand colours outside CSS: theme colour and tile colour, manifest, icons, OG image, xlsx header, contact email                      | `app/layout.tsx`, `public/site.webmanifest`, `public/icon.svg` and the favicons, `public/og-default-image.jpg`, `lib/server/backend/controllers/imports.ts`, `app/api/contact/route.ts` (the password reset email keeps the Rails HTML the parity golden master records) |

---

## 12. Pastel skin

The whole storefront wears a second look, from a kids' pastel stationery reference: a baby-blue page,
a soft pink header and pink cards, butter-yellow calls to action, deep navy text, white panels,
Nunito, pill buttons, large rounded cards and soft shadows. The home page is its source of truth;
every other customer page is built from the same tokens and shapes. The admin stays Emerald & Mint.
Function, routes and content are the same; only colours, type, radius, shadow and decorations differ.

**How it applies.** `StoreShell` sets `data-skin="pastel"` on its frame, on every customer page.
`app/theme-pastel.css` then:

- recolours the Emerald & Mint tokens for the whole document with `:root:has([data-skin='pastel'])`,
  so the dialogs and menus a page opens follow;
- sets the radius tokens (`--radius-control` 999px: pill buttons; `--radius-card` 24px;
  `--radius-panel` 28px; shadcn `--radius` 14px), `--shadow-card` and `--shadow-collage`, and the
  fonts (`--font-ink` and `--font-display` → Nunito, loaded unpreloaded in `components/ink/fonts.ts`).

Shapes tokens can't carry (the header's rounded bottom, inset card photos, the
footer's rounded top) use the `pastel:` variant (`@custom-variant pastel` in `app/globals.css`), so
they never touch the admin, which shares the forms, buttons and notices. Browsers without `:has()`
show the storefront in Emerald & Mint. The section classes shared across pages (`sectionTitle`,
`sectionTitleLink`, `cardFills`) are `components/ink/section-styles.ts`.

**Palette** (`--color-pastel-*`, one place: `app/theme-pastel.css`)

| Token                                              | Value                             | Used for                                              |
| -------------------------------------------------- | --------------------------------- | ----------------------------------------------------- |
| `pastel-sky` / `-sky-soft`                         | `#DCEBF7` / `#EEF5FC`             | The page; image wells and hovers                      |
| `pastel-pink` / `-pink-soft` / `-pink-line`        | `#FADADD` / `#FDEEF0` / `#EFA3B3` | The header, pink fills and strips; pink outlines      |
| `pastel-butter` / `-butter-hover` / `-butter-soft` | `#FFE9A8` / `#FFDC78` / `#FFF5D6` | Solid buttons, tags, the logo tile; soft butter cards |
| `pastel-mint-soft` / `pastel-lilac-soft`           | `#DFF4EA` / `#ECE6FB`             | Card and icon fills                                   |
| `pastel-navy`                                      | `#1E2A78`                         | Text and headings; text on butter                     |
| `pastel-blue`                                      | `#2F4A9E`                         | The top bar and the footer (`brand-deep`)             |

**Token mapping.** `ink` navy, `ink-soft` `#2F3B86`, `ink-muted` `#505A94`; `paper` sky,
`surface` white; `brand` navy (pressed pills, icon circles), `brand-strong` cobalt `#2D41A8`
(links, sale prices, focus); `highlight` butter with navy `on-highlight`; `tint-brand` pink-soft.
Every pair meets AA (`e2e/light-only.spec.ts`).

**Role tokens** (in `app/globals.css`, Emerald & Mint values by default, so the other pages don't
change): `header` / `on-header` / `on-header-muted` and the header's icon circles (`header-line`,
`header-chip`, `header-chip-hover`), and `cta` / `cta-hover` / `on-cta`, the `solid` button.

**Components on the skin**
The home page's layout is the approved pastel design (variant 4, revision 3), with the live
site's wording: the utility bar, category tiles, the banner with two promo cards,
the trust row, Featured products, Shop our products, the WhatsApp band, Visit or call us, footer.

- **Header**: a full-width pink bar (84px from 1024) with navy text and white icon circles, its
  bottom corners rounded (24px, 32 from 1024), `shadow-card`. The search is a pill with a navy
  button; the logo tile is butter with a navy BDH.
- **Category tiles, hero banner, promos, trust row, featured rail, WhatsApp band, visit cards**: §7.
  The banner's blobs, sparkles and squiggle sit behind the photo collage
  (`components/home/pastel-decor.tsx`, `aria-hidden`, `-z-10` in an `isolate` banner).
- **Product card**: radius 22 (28 from 640), no border, `shadow-card`, the photo on a white well
  (5:4) inset 8px (12 from 640) with radius 16 (22); the category in capitals, 16/800 names, 22/900
  prices; a soft pink heart circle, a pill discount tag and a butter Add to cart, beside the price from
  1280 (bottom-aligned). In the home page's grids the cards take pastel fills in turn (`cardFills`).
- **Shop our products**: no panel; the view toggle a white pill with the chosen view navy, white
  category pills (navy when chosen), "Show more products" white with a 2.5px pink rim.
- **Footer**: the blue, rounded top corners (40px, 28 on phones), pill chips.
- The browser bar is `pastel-blue` (`viewport` in `app/layout.tsx`; the admin's stays deep emerald,
  `app/admin/layout.tsx`), and so is the installed app's (`lib/pwa.ts`, splash in `pastel-sky`).
