'use client';

import type { ReactNode } from 'react';
import { Clock, Truck } from 'lucide-react';
import { formatCurrency } from '@/lib/currency';
import { NORMAL_DELIVERY_NOTE, type DeliveryOption } from '@/lib/delivery-options';
import { cn } from '@/lib/utils';

// The checkout's delivery options (added after the port): normal delivery, anywhere, within 7 days;
// and, when the admin offers it, urgent delivery within the city at a time the customer picks (the
// time slots come as `children`, under the urgent card once it is chosen). Charges are the server's.

interface DeliveryOptionPickerProps {
  value: DeliveryOption;
  onChange: (option: DeliveryOption) => void;
  /** Normal delivery's charge from the server's quote; null/undefined while not known. */
  normalCharge?: number | null;
  /** Urgent delivery: offered or not, and its charge (the admin's setting). */
  urgentOffered: boolean;
  urgentCharge: number | null;
  /** Why urgent delivery can't be had at this location ("only within the city"); null when it can. */
  urgentBlocked?: string | null;
  /** Where normal delivery goes, after its note ("Anywhere in Pakistan."); none when not worth saying. */
  normalArea?: string | null;
  children?: ReactNode;
}

function Choice({
  option,
  checked,
  onChange,
  disabled = false,
  icon,
  title,
  price,
  note,
  children,
}: {
  option: DeliveryOption;
  checked: boolean;
  onChange: (option: DeliveryOption) => void;
  disabled?: boolean;
  icon: ReactNode;
  title: string;
  price: string | null;
  note: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-[16px] border-2 p-4 transition-colors',
        checked ? 'border-brand bg-tint-green' : 'border-line bg-surface',
        disabled && 'opacity-70',
      )}
    >
      <label className={cn('flex items-start gap-3', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
        <input
          type="radio"
          name="delivery-option"
          value={option}
          checked={checked}
          disabled={disabled}
          onChange={() => onChange(option)}
          className="mt-1 size-5 shrink-0 accent-brand"
        />
        <span aria-hidden="true" className="mt-0.5 shrink-0 text-brand-strong">
          {icon}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-[16px] font-bold text-ink">{title}</span>
            {price && <span className="text-[16px] font-bold text-ink">{price}</span>}
          </span>
          <span className="text-[15px] text-ink-soft">{note}</span>
        </span>
      </label>
      {children}
    </div>
  );
}

export function DeliveryOptionPicker({ value, onChange, normalCharge, urgentOffered, urgentCharge, urgentBlocked = null, normalArea = null, children }: DeliveryOptionPickerProps) {
  const normalPrice = value === 'normal' && normalCharge !== null && normalCharge !== undefined ? (normalCharge === 0 ? 'Free' : formatCurrency(normalCharge)) : null;
  return (
    <div role="radiogroup" aria-label="Delivery option" className="flex flex-col gap-3">
      <Choice
        option="normal"
        checked={value === 'normal'}
        onChange={onChange}
        icon={<Truck size={20} />}
        title="Normal delivery"
        price={normalPrice}
        note={normalArea ? `${NORMAL_DELIVERY_NOTE}. ${normalArea}` : `${NORMAL_DELIVERY_NOTE}.`}
      />
      {urgentOffered && (
        <Choice
          option="urgent"
          checked={value === 'urgent'}
          onChange={onChange}
          disabled={Boolean(urgentBlocked) && value !== 'urgent'}
          icon={<Clock size={20} />}
          title="Urgent delivery"
          price={urgentCharge !== null ? formatCurrency(urgentCharge) : null}
          note={urgentBlocked ?? 'Within the city, at a delivery time you choose.'}
        >
          {value === 'urgent' && children}
        </Choice>
      )}
    </div>
  );
}
