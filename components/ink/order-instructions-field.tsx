'use client';

import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { instructionsLength, MAX_ORDER_INSTRUCTIONS } from '@/lib/order-instructions';
import { cn } from '@/lib/utils';

/**
 * The optional "Order Instructions" text area of the checkout and the admin's manual order form, laid
 * out like a `Field`, with a running count of the 500 characters it takes (lib/order-instructions.ts).
 */
export function OrderInstructionsField({
  value,
  onChange,
  id = 'instructions',
  label = 'Order Instructions (Optional)',
  placeholder = 'Any special instructions for your order?',
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  label?: string;
  placeholder?: string;
  className?: string;
}) {
  const count = instructionsLength(value);
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        name="instructions"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        maxLength={MAX_ORDER_INSTRUCTIONS}
        rows={3}
        aria-describedby={`${id}-count`}
        className="min-h-24 resize-none"
      />
      <p id={`${id}-count`} className="text-[14px] leading-[1.5] text-ink-muted">
        {count}/{MAX_ORDER_INSTRUCTIONS} characters
      </p>
    </div>
  );
}
