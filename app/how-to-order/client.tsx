'use client';

import Link from 'next/link';
import { inkButton, inkLink } from '@/components/ink/button';
import { ArrowRightIcon, CartIcon, CheckIcon, PinIcon, SearchIcon } from '@/components/ink/icons';
import { Notice } from '@/components/ink/notice';
import { PageHead, sectionHeading } from '@/components/ink/page-head';
import { tileFills } from '@/components/ink/section-styles';
import { StoreShell } from '@/components/ink/store-shell';
import { orderTutorialVideoId, youtubeEmbedUrl } from '@/lib/order-tutorial';
import { STORE_CONTACT } from '@/lib/store-contact';
import { cn } from '@/lib/utils';
import { BRAND } from '@/lib/brand';

const STEPS = [
  {
    title: 'Find your products',
    text: 'Browse the categories or search for what you need. Where there is a choice, pick the size, color, or single piece or pack.',
    Icon: SearchIcon,
  },
  {
    title: 'Add them to your cart',
    text: 'Add each item, then open the cart to check the quantities and the total.',
    Icon: CartIcon,
  },
  {
    title: 'Enter your delivery details',
    text: 'At checkout, give your name and phone, then choose delivery (pick your city and enter your address: the delivery charge shows at once) or pickup from our shop.',
    Icon: PinIcon,
  },
  {
    title: 'Place your order',
    text: 'Check the summary and place the order, as a guest or with your account. You pay cash on delivery.',
    Icon: CheckIcon,
  },
];

/** The ordering tutorial on YouTube, played on the page (the privacy-enhanced player, never autoplaying), and the steps in writing. */
export default function HowToOrderPage() {
  const videoId = orderTutorialVideoId();

  return (
    <StoreShell>
      <PageHead
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'How to Place an Order' }]}
        title="How to Place an Order"
        lead="New to ordering online? Watch this short video to see how to order from our shop, from finding your products to placing the order."
      />

      <div className="ink-container flex flex-col gap-12 pb-20 pt-10">
        <section aria-label="Tutorial video" className="mx-auto w-full max-w-[960px]">
          {videoId ? (
            <div className="overflow-hidden rounded-card bg-tint-stone shadow-(--shadow-card)">
              <iframe
                src={youtubeEmbedUrl(videoId)}
                title={`How to place an order at ${BRAND.name}`}
                className="aspect-video w-full border-0"
                loading="lazy"
                // Fullscreen through allowFullScreen alone, as YouTube's own embed code does: with "fullscreen" in
                // `allow` too, Chrome warns in the console that one overrides the other.
                allow="encrypted-media; picture-in-picture"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>
          ) : (
            <Notice tone="info" title="The video is coming soon">
              Until then, the steps below show how to order. Need a hand? Call us on{' '}
              <a href={STORE_CONTACT.phoneHref} className={inkLink}>
                {STORE_CONTACT.phoneDisplay}
              </a>{' '}
              or{' '}
              <a href={STORE_CONTACT.whatsappUrl} target="_blank" rel="noopener noreferrer" className={inkLink}>
                chat on WhatsApp
              </a>
              .
            </Notice>
          )}
        </section>

        <section className="mx-auto flex w-full max-w-[960px] flex-col gap-6">
          <h2 className={sectionHeading}>Ordering in four steps</h2>
          <ol className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2', tileFills)}>
            {STEPS.map(({ title, text, Icon }) => (
              <li key={title} className="flex gap-4 rounded-card bg-surface shadow-(--shadow-card) p-5 sm:p-6">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-[16px] bg-surface text-ink">
                  <Icon size={22} />
                </span>
                <div className="flex flex-col gap-1.5">
                  <h3 className="font-display text-[17px] font-black leading-[1.25] text-ink">{title}</h3>
                  <p className="text-[15px] leading-[1.55] text-ink-soft">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <Link href="/products" className={inkButton({ tone: 'solid', size: 'lg', className: 'self-start' })}>
            Start shopping
            <ArrowRightIcon size={18} />
          </Link>
        </section>
      </div>
    </StoreShell>
  );
}
