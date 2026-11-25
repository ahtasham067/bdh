import { deliveryArea, deliveryCharge, deliverySpeed, type FaqSettings, minimumOrder, payment, urgentSet } from '@/lib/faq';
import { REFUND_DAYS, RETURN_POLICY_PATH, RETURN_WINDOW_DAYS } from '@/lib/return-policy';
import { STORE_CONTACT } from '@/lib/store-contact';

// The shipping and delivery policy (/shipping-policy): where, how fast and at what charge the shop
// delivers. Built from the same live settings and the same sentences as the FAQ (lib/faq.ts), so it
// follows what the admin sets (delivery rule, urgent delivery, minimum order, order cutoff) and never
// says anything the FAQ doesn't.

export const SHIPPING_POLICY_PATH = '/shipping-policy';

export interface ShippingPolicySection {
  id: string;
  title: string;
  /** Paragraphs, in order. */
  text: string[];
  link?: { href: string; label: string; external?: boolean };
}

export interface ShippingPolicyFacts {
  /** The admin's delivery rule and minimum order (GET /settings); null when they couldn't be loaded. */
  settings?: FaqSettings | null;
  /** Minutes before a delivery time starts when it stops taking orders (GET /ordering). */
  leadMinutes?: number | null;
}

/** "No. You can order any amount online." → "You can order any amount online.": an FAQ answer as a statement. */
export function statement(text: string): string {
  const rest = text.replace(/^(Yes|No)[.:]\s+/, '');
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** An FAQ answer and its detail as paragraphs, without the answer's "Yes." or "No.". */
const paragraphs = ({ answer, more }: { answer: string; more?: string }) => (more ? [statement(answer), more] : [statement(answer)]);

/** The policy's sections, in order. */
export function shippingPolicySections({ settings, leadMinutes }: ShippingPolicyFacts = {}): ShippingPolicySection[] {
  const cutoff =
    urgentSet(settings) && typeof leadMinutes === 'number' && leadMinutes > 0
      ? [`Each urgent delivery time stops taking orders ${leadMinutes} minutes before it starts.`]
      : [];

  return [
    { id: 'area', title: 'Where we deliver', text: paragraphs(deliveryArea(settings)) },
    { id: 'speed', title: 'How fast', text: [...paragraphs(deliverySpeed(settings)), ...cutoff] },
    {
      id: 'charges',
      title: 'Delivery charges',
      text: [
        ...paragraphs(deliveryCharge(settings)),
        ...(settings?.deliveryPricing === 'distance'
          ? ['When the shop has to work out your delivery charge, your order shows it as “To be confirmed”, and we tell you the charge before we deliver.']
          : []),
      ],
    },
    { id: 'minimum', title: 'Minimum order', text: paragraphs(minimumOrder(settings)) },
    {
      id: 'days-off',
      title: 'Days off',
      text: ['On the shop’s days off, the website shows a notice and takes no orders. Orders already placed are not changed.'],
    },
    {
      id: 'payment',
      title: 'Paying for your order',
      text: [
        ...paragraphs(payment(settings)),
        ...(settings?.onlinePayments
          ? ['An order paid online is delivered once the payment has gone through; one that isn’t paid by its deadline is cancelled.']
          : []),
      ],
    },
    {
      id: 'courier',
      title: 'Parcels by courier',
      text: ['When we send your order by courier, its tracking number and progress show with your order, under Your Orders and on your order’s page.'],
    },
    {
      id: 'problems',
      title: 'Damaged, wrong or missing items',
      text: [
        `Message us on WhatsApp on ${STORE_CONTACT.phoneDisplay} with your order number. Items can be returned within ${RETURN_WINDOW_DAYS} days, and refunds are made the way you paid, within ${REFUND_DAYS} working days.`,
      ],
      link: { href: RETURN_POLICY_PATH, label: 'Read the return and refund policy' },
    },
  ];
}
