import type { ReactNode } from 'react';
import { paymentStatusLabel } from '@/lib/payments';
import { cn } from '@/lib/utils';

// Status pills (DESIGN.md §7 "Pills"): a pale tint with ink text and a dot in the tint's stroke
// color, so the text keeps full contrast on every tint.
const TONES = {
  blue: { bg: 'bg-tint-blue', dot: 'bg-tint-blue-ink' },
  amber: { bg: 'bg-tint-amber', dot: 'bg-tint-amber-ink' },
  rose: { bg: 'bg-tint-rose', dot: 'bg-tint-rose-ink' },
  green: { bg: 'bg-tint-green', dot: 'bg-tint-green-ink' },
  violet: { bg: 'bg-tint-violet', dot: 'bg-tint-violet-ink' },
  stone: { bg: 'bg-tint-stone', dot: 'bg-tint-stone-ink' },
  highlight: { bg: 'bg-highlight', dot: '' },
} as const;

export type PillTone = keyof typeof TONES;

export function InkPill({ tone = 'stone', children, className }: { tone?: PillTone; children: ReactNode; className?: string }) {
  const { bg, dot } = TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-[11px] py-[5px] text-[13px] font-bold leading-none',
        // The mint highlight keeps dark text at night; the tints take the page's ink.
        tone === 'highlight' ? 'text-on-highlight' : 'text-ink',
        bg,
        className,
      )}
    >
      {dot && <span aria-hidden="true" className={cn('size-2 rounded-full', dot)} />}
      {children}
    </span>
  );
}

const ORDER_STATUS: Record<string, { tone: PillTone; label: string }> = {
  pending: { tone: 'amber', label: 'Pending' },
  approved: { tone: 'violet', label: 'Approved' },
  'on-the-way': { tone: 'blue', label: 'On the way' },
  on_the_way: { tone: 'blue', label: 'On the way' },
  delivered: { tone: 'green', label: 'Delivered' },
  cancelled: { tone: 'rose', label: 'Cancelled' },
};

/** An order's status as a pill: pending amber, on the way blue, delivered green. */
export function OrderStatusPill({ status, className }: { status?: string | null; className?: string }) {
  const known = ORDER_STATUS[status || 'pending'];
  return (
    <InkPill tone={known?.tone ?? 'stone'} className={className}>
      {known?.label ?? status}
    </InkPill>
  );
}

const PAYMENT_STATUS: Record<string, PillTone> = {
  pending_payment: 'amber',
  paid: 'green',
  failed: 'rose',
  cancelled: 'rose',
  expired: 'stone',
};

/** An online payment's status (lib/payments.ts): awaiting payment, paid, failed, cancelled, expired. */
export function PaymentStatusPill({ status, className }: { status?: string | null; className?: string }) {
  const label = paymentStatusLabel(status);
  if (!label || !status) return null;
  return (
    <InkPill tone={PAYMENT_STATUS[status] ?? 'stone'} className={className}>
      {label}
    </InkPill>
  );
}
