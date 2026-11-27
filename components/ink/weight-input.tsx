'use client';

import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ink/form';
import { cn } from '@/lib/utils';
import type { WeightDraft } from '@/lib/weight';

// A weight typed in grams or kilograms (the admin's product form and delivery charges): the number and a
// g / kg selector. Kept as typed (`WeightDraft`); `draftGrams` (lib/weight.ts) turns it into the whole
// grams the server stores.

export { draftGrams, EMPTY_WEIGHT, type WeightDraft } from '@/lib/weight';

export function WeightInput({
  id,
  value,
  onChange,
  placeholder = 'Optional',
  invalid = false,
  describedBy,
  className,
}: {
  id: string;
  value: WeightDraft;
  onChange: (next: WeightDraft) => void;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}) {
  return (
    <div className={cn('flex items-stretch gap-2', className)}>
      <Input
        id={id}
        inputMode="decimal"
        value={value.value}
        onChange={(event) => onChange({ ...value, value: event.target.value })}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="min-w-0 grow"
      />
      <NativeSelect
        aria-label="Weight unit"
        id={`${id}-unit`}
        value={value.unit}
        onChange={(event) => onChange({ ...value, unit: event.target.value === 'kg' ? 'kg' : 'g' })}
        wrapperClassName="w-[84px] shrink-0"
      >
        <option value="g">g</option>
        <option value="kg">kg</option>
      </NativeSelect>
    </div>
  );
}
