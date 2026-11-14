import { cn } from '@/lib/utils';

const stepButton =
  'h-full w-11 rounded-[6px] text-[20px] transition-colors hover:bg-tint-brand outline-brand-strong focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:opacity-50 pastel:rounded-full';

interface QuantityStepperProps {
  value: number;
  onDecrease: () => void;
  onIncrease: () => void;
  decreaseLabel: string;
  increaseLabel: string;
  canDecrease?: boolean;
  canIncrease?: boolean;
  /** Shown between − and + instead of the bare count, e.g. "2 in cart". */
  label?: string;
  className?: string;
}

/** The quantity stepper (DESIGN.md §7 "Buttons", quantity stepper): − count +, 44px tall, outlined in emerald. */
export function QuantityStepper({
  value,
  onDecrease,
  onIncrease,
  decreaseLabel,
  increaseLabel,
  canDecrease = true,
  canIncrease = true,
  label,
  className,
}: QuantityStepperProps) {
  return (
    <div className={cn('flex h-11 shrink-0 items-center rounded-[8px] border-[1.5px] border-brand bg-surface font-bold text-brand-strong pastel:rounded-full', className)}>
      <button type="button" aria-label={decreaseLabel} onClick={onDecrease} disabled={!canDecrease} className={stepButton}>
        −
      </button>
      <span className="min-w-[22px] text-center" aria-live="polite">
        {label ?? value}
      </span>
      <button type="button" aria-label={increaseLabel} onClick={onIncrease} disabled={!canIncrease} className={stepButton}>
        +
      </button>
    </div>
  );
}
