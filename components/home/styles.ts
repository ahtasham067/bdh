// Shared class lists of the home page's sections (DESIGN.md §12 "Pastel home skin"). The home page
// is the only page that renders these sections, so they style it directly.

/** A section's H2 on the page's blue: "Shop by category", "Featured products", "Shop our products", "Visit or call us". */
export const homeHeading = 'font-display text-[22px] font-black leading-tight text-ink lg:text-[30px]';

/** The link at a section heading's right ("View all", "Browse all products"), a 44px tap target. */
export const homeHeadingLink =
  'flex min-h-11 shrink-0 items-center gap-1.5 font-extrabold text-brand-strong no-underline outline-brand-strong hover:underline focus-visible:outline-2';

/**
 * The product cards' backgrounds in a grid, in turn: pink, butter, mint, lilac, each with a white photo
 * well (components/ink/product-card.tsx). Deep fills at night (app/theme-pastel.css).
 */
export const cardFills =
  '[&>article:nth-child(4n+1)]:bg-pastel-pink-soft [&>article:nth-child(4n+2)]:bg-pastel-butter-soft [&>article:nth-child(4n+3)]:bg-pastel-mint-soft [&>article:nth-child(4n)]:bg-pastel-lilac-soft';
