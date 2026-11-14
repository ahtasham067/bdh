'use client';

import Link from 'next/link';
import { inkButton, inkLink } from '@/components/ink/button';
import { PhoneIcon, WhatsAppIcon } from '@/components/ink/icons';
import { PageHead, sectionHeading } from '@/components/ink/page-head';
import { StoreShell } from '@/components/ink/store-shell';
import type { FaqEntry } from '@/lib/faq';
import { STORE_CONTACT } from '@/lib/store-contact';
import { BRAND } from '@/lib/brand';

// Each question is a heading with its direct answer right under it, all open: the text is in the HTML
// for readers, search engines and AI assistants alike (no accordion hiding it).
function Entry({ entry }: { entry: FaqEntry }) {
  const headingId = `faq-${entry.id}`;
  const { link } = entry;
  return (
    <li>
      <section aria-labelledby={headingId} className="flex flex-col gap-2 rounded-card bg-surface shadow-(--shadow-card) p-5 sm:p-6">
        <h2 id={headingId} className="font-display text-[18px] font-black leading-[1.3] text-ink sm:text-[19px]">
          {entry.question}
        </h2>
        <p className="text-[16px] font-medium leading-[1.55] text-ink">{entry.answer}</p>
        {entry.more && <p className="text-[15px] leading-[1.6] text-ink-soft">{entry.more}</p>}
        {link &&
          (link.external ? (
            <a href={link.href} target="_blank" rel="noopener noreferrer" className={`${inkLink} inline-flex min-h-11 items-center self-start text-[15px]`}>
              {link.label}
            </a>
          ) : (
            <Link href={link.href} className={`${inkLink} inline-flex min-h-11 items-center self-start text-[15px]`}>
              {link.label}
            </Link>
          ))}
      </section>
    </li>
  );
}

/** The FAQ: buying stationery from the shop in Sahiwal, answers first. */
export default function FaqPage({ entries, categories }: { entries: FaqEntry[]; categories?: string[] }) {
  return (
    <StoreShell categories={categories}>
      <PageHead
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'FAQ' }]}
        title="Buying Stationery in Sahiwal: FAQ"
        lead={`Quick answers about ordering stationery, school and office supplies from ${BRAND.name}, Sahiwal: delivery, charges, payment, shop timings and returns.`}
      />

      <div className="ink-container pb-20 pt-10">
        <div className="mx-auto flex w-full max-w-[860px] flex-col gap-10">
          <ol className="flex flex-col gap-4">
            {entries.map((entry) => (
              <Entry key={entry.id} entry={entry} />
            ))}
          </ol>

          <section aria-labelledby="faq-more" className="flex flex-col gap-4">
            <h2 id="faq-more" className={sectionHeading}>
              Still have a question?
            </h2>
            <p className="text-[16px] leading-[1.6] text-ink-soft">Call or WhatsApp us during shop timings and we’ll help.</p>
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
            </div>
          </section>
        </div>
      </div>
    </StoreShell>
  );
}
