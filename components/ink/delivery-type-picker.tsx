'use client';

import type { ReactNode } from 'react';
import { MapPin, Store, Truck } from 'lucide-react';
import { formatCurrency } from '@/lib/currency';
import { NORMAL_DELIVERY_NOTE, PICKUP_NOTE, PICKUP_OUTLET, pickupAddress, type DeliveryType } from '@/lib/delivery-type';
import { DEFAULT_STORE_HOURS, hoursRows, type StoreHours } from '@/lib/store-hours';
import { cn } from '@/lib/utils';

// The checkout's (and the manual order page's) two ways to get an order: delivered by courier (the charge
// is the server's, from the city and the parcel's weight: no service name or time is ever shown), or
// picked up from the shop's Outlet 1, free. The delivery fields come as `children`, under the delivery
// card while it is chosen. With no city on the shop's list (Leopards' cities, none saved yet), delivery
// can't be chosen and says so; pickup still works.

function Choice({
  type,
  checked,
  onChange,
  icon,
  title,
  price,
  note,
  children,
  name,
  disabled = false,
}: {
  type: DeliveryType;
  checked: boolean;
  onChange: (type: DeliveryType) => void;
  icon: ReactNode;
  title: string;
  price: string | null;
  note: ReactNode;
  children?: ReactNode;
  name: string;
  disabled?: boolean;
}) {
  return (
    <div className={cn('flex flex-col gap-3 rounded-[16px] border-2 p-4 transition-colors', checked ? 'border-brand bg-tint-green' : 'border-line bg-surface')}>
      <label className={cn('flex items-start gap-3', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
        <input
          type="radio"
          name={name}
          value={type}
          checked={checked}
          disabled={disabled}
          onChange={() => onChange(type)}
          className="mt-1 size-5 shrink-0 accent-brand disabled:opacity-50"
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

/** Where and when pickup orders are collected: Outlet 1's address, its map link and the opening hours. */
export function PickupDetails({ storeHours }: { storeHours?: StoreHours }) {
  const rows = hoursRows(storeHours ?? DEFAULT_STORE_HOURS);
  return (
    <div className="flex flex-col gap-2 rounded-[12px] bg-surface p-3 text-[15px] text-ink-soft" data-testid="pickup-details">
      <p className="font-bold text-ink">
        {PICKUP_OUTLET.name}, {PICKUP_OUTLET.area}
      </p>
      <p>{pickupAddress()}</p>
      <a
        href={PICKUP_OUTLET.mapsUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 self-start font-bold text-brand-strong underline"
      >
        <MapPin size={16} aria-hidden="true" />
        Open in Google Maps
      </a>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt>{row.label}</dt>
            <dd className="text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p>{PICKUP_NOTE}</p>
    </div>
  );
}

export function DeliveryTypePicker({
  value,
  onChange,
  deliveryCharge,
  storeHours,
  name = 'delivery-type',
  deliveryUnavailable = null,
  children,
}: {
  value: DeliveryType;
  onChange: (type: DeliveryType) => void;
  /** The delivery's charge from the server's quote; null/undefined while not known (no city yet). */
  deliveryCharge?: number | null;
  storeHours?: StoreHours;
  name?: string;
  /** Why delivery can't be chosen now (no city on the shop's list), or null. */
  deliveryUnavailable?: string | null;
  children?: ReactNode;
}) {
  const price =
    value === 'delivery' && deliveryCharge !== null && deliveryCharge !== undefined ? (deliveryCharge === 0 ? 'Free' : formatCurrency(deliveryCharge)) : null;
  return (
    <div role="radiogroup" aria-label="Delivery or pickup" className="flex flex-col gap-3">
      <Choice
        type="delivery"
        name={name}
        checked={value === 'delivery'}
        onChange={onChange}
        icon={<Truck size={20} />}
        title="Delivery"
        price={deliveryUnavailable ? null : price}
        disabled={Boolean(deliveryUnavailable)}
        note={
          deliveryUnavailable ? (
            <span role="status" className="font-bold text-sale" data-testid="delivery-unavailable">
              {deliveryUnavailable}
            </span>
          ) : (
            `To your address anywhere in Pakistan, by courier. ${NORMAL_DELIVERY_NOTE}.`
          )
        }
      >
        {value === 'delivery' && !deliveryUnavailable && children}
      </Choice>
      <Choice
        type="pickup"
        name={name}
        checked={value === 'pickup'}
        onChange={onChange}
        icon={<Store size={20} />}
        title="Pickup from shop"
        price={value === 'pickup' ? 'Free' : null}
        note={`Collect it from ${PICKUP_OUTLET.name}, ${PICKUP_OUTLET.area}, Sahiwal. No delivery charge.`}
      >
        {value === 'pickup' && <PickupDetails storeHours={storeHours} />}
      </Choice>
    </div>
  );
}
