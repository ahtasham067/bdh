// Shared class lists of the storefront's sections (DESIGN.md §12 "Pastel skin"): the home page's, and
// the other pages built in their image.

/** A section's H2 on the page's blue: "Shop by category", "Featured products", "Shop our products", "Visit or call us". */
export const sectionTitle = 'font-display text-[22px] font-black leading-tight text-ink lg:text-[30px]';

/** The link at a section heading's right ("View all", "Browse all products"), a 44px tap target. */
export const sectionTitleLink =
  'flex min-h-11 shrink-0 items-center gap-1.5 font-extrabold text-brand-strong no-underline outline-brand-strong hover:underline focus-visible:outline-2';

/**
 * The product cards' backgrounds in a grid, in turn: pink, butter, mint, lilac, each with a white photo
 * well (components/ink/product-card.tsx). Deep fills at night (app/theme-pastel.css). Every storefront
 * grid of product cards takes them.
 */
export const cardFills =
  '[&>article:nth-child(4n+1)]:bg-pastel-pink-soft [&>article:nth-child(4n+2)]:bg-pastel-butter-soft [&>article:nth-child(4n+3)]:bg-pastel-mint-soft [&>article:nth-child(4n)]:bg-pastel-lilac-soft';

/** The same fills for a list of tiles (the ordering steps, the return steps): `<li>`s in turn. */
export const tileFills =
  '[&>li:nth-child(4n+1)]:bg-pastel-pink-soft [&>li:nth-child(4n+2)]:bg-pastel-butter-soft [&>li:nth-child(4n+3)]:bg-pastel-mint-soft [&>li:nth-child(4n)]:bg-pastel-lilac-soft';

/** `cardFills` for cards that sit each in a box of its own (the related products' carousel). */
export const wrappedCardFills =
  '[&>div:nth-child(4n+1)>article]:bg-pastel-pink-soft [&>div:nth-child(4n+2)>article]:bg-pastel-butter-soft [&>div:nth-child(4n+3)>article]:bg-pastel-mint-soft [&>div:nth-child(4n)>article]:bg-pastel-lilac-soft';
