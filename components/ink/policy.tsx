import type { ReactNode } from 'react';
import { inkButton } from '@/components/ink/button';
import { PhoneIcon, WhatsAppIcon } from '@/components/ink/icons';
import { sectionHeading } from '@/components/ink/page-head';
import { STORE_CONTACT } from '@/lib/store-contact';

// The policy pages' shared parts (privacy, terms, shipping): one white sheet of headed sections.

/** The sheet the sections sit on, with the date the page last changed when it has one. */
export function PolicyArticle({ updated, children }: { updated?: string; children: ReactNode }) {
  return (
    <div className="ink-container pb-20 pt-10">
      <article className="mx-auto flex w-full max-w-[860px] flex-col gap-10 rounded-panel bg-surface px-5 py-8 shadow-(--shadow-card) sm:px-10 sm:py-10">
        {updated && <p className="text-[14px] text-ink-muted">Last updated: {updated}</p>}
        {children}
      </article>
    </div>
  );
}

export function PolicySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className={sectionHeading}>{title}</h2>
      <div className="flex flex-col gap-3 text-[15px] leading-[1.6] text-ink-soft sm:text-[16px]">{children}</div>
    </section>
  );
}

export function PolicyList({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 pl-5 marker:text-brand-strong">{children}</ul>;
}

/** A word or phrase to stand out in a policy's text. */
export const policyStrong = 'font-semibold text-ink';

/** The shop's WhatsApp, phone and email, as buttons (full width on phones). */
export function PolicyContactButtons() {
  return (
    <div className="flex flex-wrap gap-3">
      <a
        href={STORE_CONTACT.whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={inkButton({ tone: 'solid', size: 'lg', className: 'max-sm:basis-full' })}
      >
        <WhatsAppIcon size={19} />
        Message us on WhatsApp
      </a>
      <a href={STORE_CONTACT.phoneHref} className={inkButton({ tone: 'outline', size: 'lg', className: 'max-sm:basis-full' })}>
        <PhoneIcon size={18} />
        {STORE_CONTACT.phoneDisplay}
      </a>
      <a href={STORE_CONTACT.emailHref} className={inkButton({ tone: 'outline', size: 'lg', className: 'max-sm:basis-full' })}>
        Email us
      </a>
    </div>
  );
}

/** A link inside a policy's text. */
export const policyLink = 'font-semibold text-brand-strong underline';
