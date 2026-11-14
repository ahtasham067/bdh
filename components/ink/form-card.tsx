import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface FormCardProps {
  title: ReactNode;
  description?: ReactNode;
  /** Shown above the title (the admin login's logo mark). */
  mark?: ReactNode;
  children: ReactNode;
  /** Below a hairline at the bottom of the card (links to the other auth pages). */
  footer?: ReactNode;
  className?: string;
}

/**
 * A single form on its own page (DESIGN.md §7 "Form card"): a white card on the page background,
 * radius 12, 1px line, Poppins title. On the pastel skin (the storefront; the admin login keeps the
 * Emerald & Mint card): radius 28, no line, the soft shadow and a black title.
 */
export function FormCard({ title, description, mark, children, footer, className }: FormCardProps) {
  return (
    <div className="flex flex-1 items-center justify-center bg-paper px-4 py-10 sm:py-14">
      <div className={cn('flex w-full max-w-[460px] flex-col gap-6 rounded-[12px] border border-line bg-surface px-6 py-8 sm:px-8 pastel:rounded-[28px] pastel:border-transparent pastel:shadow-(--shadow-card) pastel:sm:px-10 pastel:sm:py-10', className)}>
        <div className="flex flex-col gap-2">
          {mark}
          <h1 className="font-display text-[26px] font-semibold leading-[1.15] text-ink sm:text-[30px] pastel:font-black pastel:tracking-[-0.02em]">{title}</h1>
          {description && <p className="text-[15px] leading-[1.55] text-ink-soft">{description}</p>}
        </div>
        {children}
        {footer && <div className="flex flex-col gap-3 border-t border-line pt-6">{footer}</div>}
      </div>
    </div>
  );
}
