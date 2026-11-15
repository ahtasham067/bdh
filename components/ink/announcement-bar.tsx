'use client';

import Link from 'next/link';
import { CashIcon, ClockIcon, TruckIcon, WhatsAppIcon } from '@/components/ink/icons';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { formatCurrency } from '@/lib/currency';
import { ORDER_TUTORIAL_PATH } from '@/lib/order-tutorial';
import { STORE_CONTACT } from '@/lib/store-contact';

// DESIGN.md §7 "Utility bar": the store's promises on the left, WhatsApp orders, How to order,
// Track order and Contact on the right. Phones show the first promise only.
export function AnnouncementBar() {
  const settings = useStoreSettings();
  const item = 'flex items-center gap-[7px] whitespace-nowrap';
  const icon = 'text-on-deep-icon';
  const freeFrom = settings?.freeDeliveryThreshold ?? 0;
  // What delivery the shop offers now (Settings): urgent delivery in Sahiwal, delivery across Pakistan, or home delivery.
  const delivery = settings?.urgentEnabled ? 'Urgent delivery in Sahiwal' : settings?.deliveryPricing === 'zones' ? 'Delivery across Pakistan' : 'Home delivery';
  // The bar's full height to tap (tablets show these links too).
  const link = 'flex h-9 items-center text-on-deep no-underline transition-colors hover:text-white hover:underline';
  return (
    <div data-announcement className="shrink-0 bg-brand-deep text-[13px] text-on-deep">
      <div className="ink-container flex h-9 items-center justify-between gap-6 max-md:justify-center">
        <div className="flex items-center gap-[22px]">
          <span className={item}>
            <TruckIcon size={15} className={icon} />
            {/* The amount the admin sets; until it has loaded (or with free delivery off), cash on delivery. */}
            {freeFrom > 0 ? `Free delivery on orders of ${formatCurrency(freeFrom)} or more` : 'Cash on delivery available'}
          </span>
          <span className={`${item} max-md:hidden`}>
            <ClockIcon size={15} strokeWidth={2} className={icon} />
            {delivery}
          </span>
          {freeFrom > 0 && (
            <span className={`${item} max-lg:hidden`}>
              <CashIcon size={15} strokeWidth={2} className={icon} />
              Cash on delivery
            </span>
          )}
        </div>
        <div className="flex items-center gap-[22px] max-md:hidden">
          <span className={`${item} max-xl:hidden`}>
            <WhatsAppIcon size={15} strokeWidth={2} className={icon} />
            WhatsApp orders: {STORE_CONTACT.phoneDisplay}
          </span>
          <nav aria-label="Store" className="flex items-center">
            {/* From 1024 only: below that the bar has no room for it, and the header's menu lists it. */}
            <Link href={ORDER_TUTORIAL_PATH} className={`${link} max-lg:hidden`}>
              How to order
            </Link>
            <span aria-hidden="true" className="mx-[22px] h-4 border-l border-white/25 max-lg:hidden" />
            <Link href="/orders" className={link}>
              Track order
            </Link>
            <span aria-hidden="true" className="mx-[22px] h-4 border-l border-white/25" />
            <Link href="/contact" className={link}>
              Contact
            </Link>
          </nav>
        </div>
      </div>
    </div>
  );
}
