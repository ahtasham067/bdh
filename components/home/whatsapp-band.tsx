import { Blob, Sparkle } from '@/components/ink/pastel-decor';
import { WhatsAppIcon } from '@/components/ink/icons';
import { STORE_CONTACT } from '@/lib/store-contact';

/**
 * "Send us your list" call to action (DESIGN.md §7 "WhatsApp band"): a butter-yellow strip (deep at
 * night) with a navy WhatsApp circle and a navy button.
 */
export function WhatsAppBand() {
  return (
    <section className="ink-container mt-7 lg:mt-[30px]">
      <div className="relative isolate flex flex-col items-start gap-4 overflow-hidden rounded-[24px] bg-pastel-butter px-5 py-6 shadow-(--shadow-card) dark:bg-pastel-butter-soft md:flex-row md:items-center md:gap-7 md:rounded-[30px] md:px-11 md:py-[34px]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <Blob variant={1} className="absolute -top-32 right-[200px] size-[260px] text-pastel-butter-soft opacity-70 dark:hidden max-md:right-[-60px]" />
          <Sparkle className="absolute right-[34%] top-5 size-4 text-pastel-pink-line" />
        </div>
        <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand md:size-[72px]">
          <WhatsAppIcon size={32} />
        </span>
        <div className="flex flex-col gap-2">
          <h2 className="font-display text-[20px] font-black leading-[1.2] text-ink md:text-[26px]">
            Short on time? Send us your list and we&apos;ll pack it.
          </h2>
          <p className="max-w-[600px] leading-[1.55] text-ink-soft">
            Type it out or send a photo of the list on WhatsApp. We&apos;ll reply with the total and deliver it to your door.
          </p>
        </div>
        <div className="flex w-full flex-col items-stretch gap-2.5 md:ml-auto md:w-auto md:items-center">
          <a
            href={STORE_CONTACT.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-[54px] items-center justify-center gap-2.5 whitespace-nowrap rounded-full bg-brand px-[26px] text-[15px] font-black text-on-brand no-underline outline-brand-strong transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <WhatsAppIcon size={20} />
            Chat on WhatsApp
          </a>
          <span className="text-center text-[14px] font-extrabold text-ink-soft">{STORE_CONTACT.phoneDisplay}</span>
        </div>
      </div>
    </section>
  );
}
