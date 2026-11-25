import type { ReactNode } from 'react';
import { sectionTitle } from '@/components/ink/section-styles';
import { ClockIcon, PhoneIcon, PinIcon } from '@/components/ink/icons';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { STORE_CONTACT, STORE_OUTLETS } from '@/lib/store-contact';
import { DEFAULT_STORE_HOURS, hoursNote, hoursRows, type StoreHours } from '@/lib/store-hours';
import { cn } from '@/lib/utils';

// The vertical padding (cancelled by the negative margin) gives the links a 44px tap target.
const cardLink =
  '-my-[13px] self-start py-[13px] font-bold text-brand-strong underline underline-offset-[3px] transition-colors hover:text-ink pastel:font-black';

// On the pastel skin the cards are pink, butter and mint, each glyph on a white square.
export function InfoCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-(--shadow-card) lg:p-6 pastel:gap-3.5 pastel:rounded-[26px] pastel:border-transparent pastel:lg:p-[26px]">
      <h3 className="flex items-center gap-2.5 font-display text-[18px] font-semibold text-ink pastel:gap-3.5 pastel:text-[20px] pastel:font-black">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-tint-brand text-brand-strong pastel:size-[52px] pastel:rounded-[18px] pastel:bg-surface pastel:text-ink"
        >
          {icon}
        </span>
        {title}
      </h3>
      {children}
    </div>
  );
}

/** "Visit or call us": address, opening hours and contact (DESIGN.md §7 "Visit cards"). */
export function VisitUs({ storeHours }: { storeHours?: StoreHours }) {
  return (
    <section aria-labelledby="visit-title" className="ink-container mt-9 lg:mt-11">
      <h2 id="visit-title" className={cn(sectionTitle, 'mb-3.5 lg:mb-[18px]')}>
        Visit or call us
      </h2>
      <StoreInfoCards storeHours={storeHours} />
    </section>
  );
}

/**
 * The three info cards (outlets, hours, call), three across from 768px; also on the contact page. The
 * hours come from the server page when it loaded them, else from GET /api/settings.
 */
export function StoreInfoCards({ storeHours }: { storeHours?: StoreHours }) {
  const settings = useStoreSettings();
  const hours = storeHours ?? settings?.storeHours ?? DEFAULT_STORE_HOURS;
  const note = hoursNote(hours);
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4 pastel:[&>div:nth-child(1)]:bg-pastel-pink pastel:[&>div:nth-child(2)]:bg-pastel-butter pastel:[&>div:nth-child(3)]:bg-pastel-mint-soft">
      <InfoCard icon={<PinIcon size={20} />} title="Our outlets">
        {/* Each outlet with its own directions link (named for screen readers: "Get directions to Outlet 1"). */}
        <ul className="flex flex-col gap-3">
          {STORE_OUTLETS.map((outlet) => (
            <li key={outlet.name} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="leading-[1.55] text-ink-soft pastel:font-semibold">
                <b className="font-bold text-ink">{outlet.name}</b> · {outlet.area}, Sahiwal
              </span>
              <a
                href={outlet.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cardLink}
                aria-label={`Get directions to ${outlet.name}, ${outlet.area}`}
              >
                Directions
              </a>
            </li>
          ))}
        </ul>
      </InfoCard>

      <InfoCard icon={<ClockIcon size={20} />} title="Store hours">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3.5 gap-y-1.5">
          {hoursRows(hours).map((row) => (
            <div key={row.label} className="contents">
              <dt className="text-ink-soft">{row.label}</dt>
              <dd className="text-right font-bold text-ink">{row.value}</dd>
            </div>
          ))}
        </dl>
        {note && <p className="text-[13px] text-ink-muted">{note}</p>}
      </InfoCard>

      <InfoCard icon={<PhoneIcon size={20} />} title="Call, WhatsApp or email">
        <a
          href={STORE_CONTACT.phoneHref}
          className="-my-1.5 self-start py-1.5 font-display text-[22px] font-bold text-ink no-underline transition-colors hover:text-brand-strong pastel:text-[26px] pastel:font-black pastel:tracking-[-0.01em] pastel:lg:text-[28px]"
        >
          {STORE_CONTACT.phoneDisplay}
        </a>
        <div className="flex flex-wrap gap-4">
          <a href={STORE_CONTACT.whatsappUrl} target="_blank" rel="noopener noreferrer" className={cardLink}>
            Chat on WhatsApp
          </a>
          <a href={STORE_CONTACT.emailHref} className={`${cardLink} break-all`}>
            {STORE_CONTACT.email}
          </a>
        </div>
      </InfoCard>
    </div>
  );
}
