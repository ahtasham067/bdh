import { formatAdjustment, ROUNDING_LABEL } from '@/lib/bill';
import { toPaisa } from '@/lib/money';
import { cn } from '@/lib/utils';

/**
 * A bill's rounding adjustment as its own small line, inside the bill's <dl> (lib/bill.ts): items and
 * delivery are worked out to the paisa and only the total is rounded to a whole rupee, so this line
 * makes the bill add up. Nothing when there is none.
 */
export function RoundingRow({ amount, className }: { amount: number | null | undefined; className?: string }) {
  if (amount === null || amount === undefined || toPaisa(amount) === 0) return null;
  return (
    <div className={cn('flex justify-between gap-4 text-[14px] text-ink-muted', className)}>
      <dt>{ROUNDING_LABEL}</dt>
      <dd className="font-bold tabular-nums">{formatAdjustment(amount)}</dd>
    </div>
  );
}
