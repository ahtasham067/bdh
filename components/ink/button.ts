import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

// Emerald & Mint button recipes (DESIGN.md §7 "Buttons"), for Link, <a> and <button> alike.
// Radius lives in `size` only: tailwind-merge doesn't know the custom radius tokens, so two
// radius classes must never meet in one class list.
const inkButtonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2.5 whitespace-nowrap font-bold [&_svg]:shrink-0 no-underline transition-colors outline-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
  {
    variants: {
      tone: {
        // `cta`: the brand fill in Emerald & Mint, butter yellow on the pastel skin.
        solid: 'bg-cta text-on-cta hover:bg-cta-hover hover:text-on-cta',
        // On the pastel skin: white with a pink rim and navy text, like the home banner's second button.
        outline:
          'border-[1.5px] border-brand bg-surface text-brand-strong hover:bg-tint-brand hover:text-brand-strong pastel:border-2 pastel:border-pastel-pink-line pastel:font-extrabold pastel:text-ink pastel:hover:bg-pastel-pink-soft pastel:hover:text-ink',
        highlight: 'bg-highlight text-on-highlight hover:bg-highlight-hover hover:text-on-highlight',
        // Inactive filter pill, cart and menu buttons; `aria-pressed` turns a pill solid.
        control: 'border-[1.5px] border-line-strong bg-surface text-ink-soft hover:bg-paper-hover hover:text-ink aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-on-brand aria-pressed:hover:bg-brand-hover',
      },
      size: {
        card: 'h-11 rounded-control px-4 text-[14px]',
        pill: 'h-11 rounded-control px-4 text-[14px]',
        md: 'h-[46px] rounded-control px-5 text-[15px]',
        lg: 'h-[50px] rounded-control px-6 text-[15px]',
        xl: 'h-[52px] rounded-control px-7 text-[16px]',
        band: 'h-[46px] rounded-control px-5 text-[15px]',
      },
    },
    defaultVariants: { tone: 'solid', size: 'md' },
  },
);

export type InkButtonOptions = VariantProps<typeof inkButtonVariants> & { className?: string };

export function inkButton({ tone, size, className }: InkButtonOptions = {}) {
  return cn(inkButtonVariants({ tone, size }), className);
}

/** Underlined text link (DESIGN.md §8). */
export const inkLink =
  'font-bold text-brand-strong underline underline-offset-2 transition-colors hover:text-brand-strong outline-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 rounded-[2px]';
