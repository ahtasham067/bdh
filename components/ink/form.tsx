'use client';

import { useState, type ComponentProps, type ReactNode } from 'react';
import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

// Form pieces on top of the restyled shadcn Input and Label (DESIGN.md §7 "Forms").

/** A labelled control: 15/700 label, 8px above the control, optional hint below. */
export function Field({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-[14px] leading-[1.5] text-ink-muted">{hint}</p>}
    </div>
  );
}

/** The input look for native `<select>`s: 44px, 1.5px `line-strong`, radius 12, chevron at the right. */
export function NativeSelect({ className, wrapperClassName, ...props }: ComponentProps<'select'> & { wrapperClassName?: string }) {
  return (
    <div className={cn('relative', wrapperClassName)}>
      <select
        className={cn(
          'h-11 w-full appearance-none rounded-[8px] pastel:rounded-[14px] border-[1.5px] border-line-strong bg-surface pl-3.5 pr-10 text-[16px] text-ink outline-none sm:text-[15px] transition-colors focus-visible:border-brand-strong focus-visible:ring-2 focus-visible:ring-brand-strong/25 disabled:opacity-50',
          className,
        )}
        {...props}
      />
      <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-muted" />
    </div>
  );
}

/** A password input with a show/hide toggle inside its right edge. */
export function PasswordInput({ className, ...props }: Omit<ComponentProps<typeof Input>, 'type'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input type={visible ? 'text' : 'password'} className={cn('pr-12', className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((shown) => !shown)}
        aria-label="Show password"
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-[8px] pastel:rounded-r-[14px] text-ink-muted transition-colors outline-brand-strong hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        {visible ? <EyeOff size={18} strokeWidth={2} /> : <Eye size={18} strokeWidth={2} />}
      </button>
    </div>
  );
}
