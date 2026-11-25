'use client';

import { CashIcon, CheckIcon, ClipboardIcon, ClockIcon, CloseIcon, TagIcon, WhatsAppIcon } from '@/components/ink/icons';
import { PageHead, sectionHeading } from '@/components/ink/page-head';
import { PolicyContactButtons } from '@/components/ink/policy';
import { tileFills } from '@/components/ink/section-styles';
import { StoreShell } from '@/components/ink/store-shell';
import { REFUND_DAYS, RETURN_WINDOW_DAYS } from '@/lib/return-policy';
import { cn } from '@/lib/utils';

// The shop owner's terms, as confirmed: nothing here beyond them.
const RULES = [
  {
    title: `Within ${RETURN_WINDOW_DAYS} days`,
    text: `Return an item within ${RETURN_WINDOW_DAYS} days of delivery, or of buying it in our shop.`,
    Icon: ClockIcon,
  },
  {
    title: 'Unused, in its original packaging',
    text: 'The item must be unused and still in its original packaging.',
    Icon: TagIcon,
  },
  {
    title: 'Your order number or receipt',
    text: 'Show the order number of your online order, or the receipt from our shop.',
    Icon: ClipboardIcon,
  },
  {
    title: 'What can’t be returned',
    text: 'Opened or used consumables, such as ink, glue, refills, and pens or markers that have been tried.',
    Icon: CloseIcon,
  },
  {
    title: 'Exchange or refund',
    text: 'Choose another item, or get your money back.',
    Icon: CashIcon,
  },
  {
    title: 'How to return',
    text: 'Message us on WhatsApp with your order number. Then bring the item to our shop, or we can collect it on our next visit.',
    Icon: WhatsAppIcon,
  },
];

// How the money comes back: the way it was paid, within REFUND_DAYS working days (the owner's terms).
const REFUNDS = [
  {
    title: 'Paid in cash',
    text: 'Paid cash on delivery or in our shop? We refund you in cash at our shop, or on our next visit.',
    Icon: CashIcon,
  },
  {
    title: 'Paid online',
    text: 'Paid by bank card, bank account, Easypaisa or JazzCash? We refund the same card, account or wallet through PayFast, our payment provider.',
    Icon: CheckIcon,
  },
  {
    title: `Within ${REFUND_DAYS} working days`,
    text: `We make your refund within ${REFUND_DAYS} working days of the item coming back to us, or of a paid order being cancelled before delivery.`,
    Icon: ClockIcon,
  },
];

type Rule = (typeof RULES)[number];

/** One rule as a tile: its icon, title and text. */
function RuleTiles({ rules }: { rules: Rule[] }) {
  return (
    <ul className={cn('grid grid-cols-1 gap-4 sm:grid-cols-2', tileFills)}>
      {rules.map(({ title, text, Icon }) => (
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
    </ul>
  );
}

/** The store's return and refund policy: when an item can come back, how, and how the money comes back. */
export default function ReturnPolicyPage() {
  return (
    <StoreShell>
      <PageHead
        breadcrumbs={[{ name: 'Home', href: '/' }, { name: 'Return & Refund Policy' }]}
        title="Return & Refund Policy"
        lead={`Not satisfied with your purchase? You can return eligible items within ${RETURN_WINDOW_DAYS} days, for an exchange or a refund, and refunds are made within ${REFUND_DAYS} working days.`}
      />

      <div className="ink-container pb-20 pt-10">
        <section className="mx-auto flex w-full max-w-[960px] flex-col gap-6">
          <h2 className={sectionHeading}>Returning an item</h2>
          <RuleTiles rules={RULES} />
          <h2 className={cn(sectionHeading, 'mt-4')}>Refunds</h2>
          <RuleTiles rules={REFUNDS} />
          <PolicyContactButtons />
        </section>
      </div>
    </StoreShell>
  );
}
