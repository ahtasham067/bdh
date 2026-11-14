import { CartIcon } from '@/components/ink/icons';

/**
 * "Online only" (DESIGN.md §7 "Online only strip"): a slim note above the home hero that the shop's
 * products are bought online. One line from 640px; two short centered lines on phones. It slides in
 * once as the page loads (not with reduced motion).
 */
export function OnlineOnlyBanner() {
  return (
    <div className="ink-container pt-3 lg:pt-[18px]">
      <p
        data-online-only
        className="flex flex-col items-center justify-center gap-0.5 rounded-[22px] border border-tint-brand-line bg-tint-brand px-4 py-2.5 sm:rounded-full text-center text-[14px] leading-[1.4] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-500 sm:flex-row sm:gap-3 lg:text-[15px]"
      >
        <span className="flex items-center gap-2">
          <CartIcon size={18} className="shrink-0 text-brand-strong" />
          <b className="font-bold text-brand-strong">Online Only</b>
        </span>{' '}
        <span aria-hidden="true" className="h-4 border-l border-line-strong max-sm:hidden" />
        <span className="text-ink-soft">Shop Your Favorite Products Online!</span>
      </p>
    </div>
  );
}
