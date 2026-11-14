import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { inkLink } from '@/components/ink/button';
import { cn } from '@/lib/utils';
import { Breadcrumbs, type Crumb } from '@/components/ink/breadcrumbs';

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

/**
 * The top of an inner page: breadcrumbs or a back link, the H1 and an optional lead on a white strip
 * (DESIGN.md §7 "Page head").
 */
export function PageHead({ title, lead, back, breadcrumbs, aside, className }: PageHeadProps) {
  return (
    <section className={cn('border-b border-line bg-surface', className)}>
      <div className="ink-container">
        <div className="flex flex-col gap-5 py-6 lg:flex-row lg:items-end lg:justify-between lg:gap-10 lg:py-8">
          <div className="flex min-w-0 flex-col gap-3">
            {breadcrumbs ? <Breadcrumbs items={breadcrumbs} /> : back && <BackLink href={back.href}>{back.label}</BackLink>}
            <h1 className="font-display text-[26px] font-semibold leading-[1.15] text-ink sm:text-[30px]">{title}</h1>
            {lead && <p className="max-w-[620px] text-[15px] leading-[1.55] text-ink-soft sm:text-[16px]">{lead}</p>}
          </div>
          {aside && <div className="flex shrink-0 flex-wrap items-center gap-3">{aside}</div>}
        </div>
      </div>
    </section>
  );
}

/** Section heading inside a page. */
export const sectionHeading = 'font-display text-[22px] font-semibold text-ink sm:text-[24px]';

/** A white content panel (DESIGN.md §7 "Panel"): the home page's product sections. */
export const panel = 'rounded-panel border border-line bg-surface px-3 py-4 shadow-(--shadow-card) sm:p-6 pastel:border-transparent';

/** The heading of a panel. */
export const panelHeading = 'font-display text-[20px] font-semibold text-ink sm:text-[24px] pastel:font-extrabold';
