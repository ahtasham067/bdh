'use client';

import { CashIcon, TagIcon, TruckIcon, WhatsAppIcon } from '@/components/ink/icons';
import { useStoreSettings } from '@/hooks/use-store-settings';
import { formatCurrency } from '@/lib/currency';
import { STORE_CONTACT } from '@/lib/store-contact';

/**
 * The store's four promises under the home hero (DESIGN.md §7 "Trust row"): four see-through white
 * badges with a white rim, each glyph on a white square.
 */
export function TrustRow() {
  const settings = useStoreSettings();
  const freeFrom = settings?.freeDeliveryThreshold ?? 0;
  const items = [
    { icon: CashIcon, title: 'Cash on delivery', text: 'Pay when it arrives' },
    {
      icon: TruckIcon,
      title: settings?.deliveryPricing === 'zones' ? 'Delivery across Pakistan' : 'Home delivery',
      text: settings?.urgentEnabled ? 'Urgent in Sahiwal, at your time' : 'Within 7 days',
    },
    freeFrom > 0
      ? { icon: TagIcon, title: 'Free delivery', text: `On orders of ${formatCurrency(freeFrom)} or more` }
      : { icon: TagIcon, title: 'Fair prices', text: 'Discounts on everyday items' },
    { icon: WhatsAppIcon, title: 'Order on WhatsApp', text: STORE_CONTACT.phoneDisplay },
  ];
  return (
    <div className="ink-container mt-4">
      <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-4">
        {items.map(({ icon: Icon, title, text }) => (
          <li
            key={title}
            className="flex items-start gap-2.5 rounded-[20px] border-2 border-surface bg-surface/60 p-3.5 max-[419px]:flex-col max-[419px]:gap-2 lg:items-center lg:gap-3.5 lg:rounded-[24px] lg:p-[18px]"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-[12px] bg-surface text-ink lg:size-[46px] lg:rounded-[14px]">
              <Icon size={22} strokeWidth={1.8} />
            </span>
            <span className="flex flex-col">
              <b className="text-[14px] font-black text-ink lg:text-[15px]">{title}</b>
              <small className="mt-0.5 text-[12px] font-semibold text-ink-muted lg:text-[13px]">{text}</small>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
