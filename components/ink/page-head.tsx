import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { inkLink } from '@/components/ink/button';
import { cn } from '@/lib/utils';
import { Breadcrumbs, type Crumb } from '@/components/ink/breadcrumbs';
import { Blob, Sparkle } from '@/components/ink/pastel-decor';

/** Underlined text link with a leading arrow, for "Back to …" (DESIGN.md §7 "Page head"). */
export function BackLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    // The vertical padding (cancelled by the negative margin) gives the link a 44px tap target.
    <Link href={href} className={cn(inkLink, '-my-[13px] inline-flex items-center gap-1.5 self-start py-[13px] text-[15px]', className)}>
      <ArrowLeft size={18} strokeWidth={2} aria-hidden="true" className="shrink-0" />
      {children}
    </Link>
  );
}

interface PageHeadProps {
  title: ReactNode;
  lead?: ReactNode;
  back?: { href: string; label: string };
  /** Where the page sits (Home › Products › …), above the title; instead of `back`. */
  breadcrumbs?: Crumb[];
  /** Right-hand side on wide screens (actions, a count); below the title on narrow ones. */
  aside?: ReactNode;
  className?: string;
}

/** The page head's blobs and sparkles on the pastel skin, behind its text (the home banner's, smaller). */
function PageHeadDecor() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden overflow-hidden pastel:block">
      <Blob className="absolute -right-16 -top-28 size-[260px] text-surface opacity-80 max-sm:-right-24 max-sm:-top-32 lg:-top-20 lg:right-[6%] lg:size-[300px]" />
      <Blob variant={1} className="absolute -bottom-16 right-[38%] size-[120px] text-pastel-butter max-lg:hidden" />
      <Sparkle className="absolute right-6 top-6 size-5 text-pastel-pink-line sm:right-10" />
      <Sparkle className="absolute bottom-6 right-[30%] size-3.5 text-pastel-butter-hover max-lg:hidden" />
    </div>
  );
}

/**
 * The top of an inner page: breadcrumbs or a back link, the H1 and an optional lead on a white strip
 * (DESIGN.md §7 "Page head"). On the pastel skin, a pink banner with rounded corners on the page's
 * blue, like the home page's, with its blobs and sparkles behind the text.
 */
export function PageHead({ title, lead, back, breadcrumbs, aside, className }: PageHeadProps) {
  return (
    <section className={cn('border-b border-line bg-surface pastel:border-b-0 pastel:bg-transparent', className)}>
      <div className="ink-container pastel:pt-4 pastel:lg:pt-[30px]">
        <div className="relative isolate flex flex-col gap-5 overflow-hidden py-6 lg:flex-row lg:items-end lg:justify-between lg:gap-10 lg:py-8 pastel:rounded-panel pastel:bg-pastel-pink pastel:px-5 pastel:shadow-(--shadow-card) pastel:sm:px-8 pastel:lg:py-10 pastel:xl:rounded-[30px] pastel:xl:px-12">
          <PageHeadDecor />
          <div className="flex min-w-0 flex-col gap-3">
            {breadcrumbs ? <Breadcrumbs items={breadcrumbs} /> : back && <BackLink href={back.href}>{back.label}</BackLink>}
            <h1 className="font-display text-[26px] font-semibold leading-[1.15] text-ink sm:text-[30px] pastel:font-black pastel:tracking-[-0.02em] pastel:md:text-[36px]">
              {title}
            </h1>
            {lead && <p className="max-w-[620px] text-[15px] leading-[1.55] text-ink-soft sm:text-[16px]">{lead}</p>}
          </div>
          {aside && <div className="flex shrink-0 flex-wrap items-center gap-3">{aside}</div>}
        </div>
      </div>
    </section>
  );
}

/** Section heading inside a page. */
export const sectionHeading = 'font-display text-[22px] font-semibold text-ink sm:text-[24px] pastel:font-black';

/** A white content panel (DESIGN.md §7 "Panel"): the home page's product sections. */
export const panel = 'rounded-panel border border-line bg-surface px-3 py-4 shadow-(--shadow-card) sm:p-6 pastel:border-transparent';

/** The heading of a panel. */
export const panelHeading = 'font-display text-[20px] font-semibold text-ink sm:text-[24px] pastel:font-black';
