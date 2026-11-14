import type { DeliverySlot } from '@/lib/delivery-slots';

interface DeliverySlotPickerProps {
  slots: DeliverySlot[];
  value: string;
  onChange: (slotId: string) => void;
  /** Show the "required" message when no slot is picked (after a submit attempt). */
  showRequired?: boolean;
  requiredMessage?: string;
  /** The times are still being asked for. */
  loading?: boolean;
}

/**
 * Delivery time slots as pressable cards (DESIGN.md §7 "Choice cards"), two across; the chosen
 * one is emerald. Used by checkout and the admin's manual order.
 */
export function DeliverySlotPicker({
  slots,
  value,
  onChange,
  showRequired,
  requiredMessage = 'A delivery time slot is required to place your order.',
  loading = false,
}: DeliverySlotPickerProps) {
  // The days the times are on, in order: "today", "tomorrow", "Wed 22 Oct".
  const days = [...new Set(slots.map((slot) => slot.dateLabel))].map((day) => (day === 'Today' || day === 'Tomorrow' ? day.toLowerCase() : day));

  return (
    <div className="flex flex-col gap-3">
      {slots.length > 0 && (
        <p className="text-[14px] font-bold text-ink-muted">
          Showing the available times for {days.join(' and ')}
        </p>
      )}
      {/* Two across once the list has room for two (288px): one per row on narrow phones, where the times would wrap. */}
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @2xs:grid-cols-2">
          {slots.map((slot) => (
            <button
              key={slot.id}
              type="button"
              onClick={() => onChange(slot.id)}
              aria-pressed={value === slot.id}
              className="group flex flex-col items-start gap-1 rounded-[8px] border-[1.5px] pastel:rounded-[18px] border-line-strong bg-surface px-4 py-3 text-left text-ink transition-colors outline-brand-strong hover:bg-paper-hover focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-on-brand aria-pressed:hover:bg-brand-hover"
            >
              <span className="text-[17px] font-bold">{slot.label}</span>
              <span className="text-[14px] text-ink-muted group-aria-pressed:text-on-brand-muted">{slot.sub}</span>
              <span className="text-[13px] font-bold text-tint-blue-ink group-aria-pressed:text-on-brand">{slot.dateLabel}</span>
            </button>
          ))}
        </div>
      </div>
      {loading && <p className="text-[15px] text-ink-muted">Loading delivery times...</p>}
      {!loading && slots.length === 0 && (
        <p className="rounded-[8px] border border-line bg-paper px-3 py-2 pastel:rounded-[14px] text-[15px] text-ink-soft">
          No delivery times are open right now. Please check again later, or call or WhatsApp us to order.
        </p>
      )}
      {!value && showRequired && (
        <p role="alert" className="rounded-[8px] pastel:rounded-[14px] border border-tint-rose-line bg-tint-rose px-3 py-2 text-[15px] text-ink">
          {requiredMessage}
        </p>
      )}
    </div>
  );
}
