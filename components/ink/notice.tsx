'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

const TONES = {
  error: { box: 'border-tint-rose-line bg-tint-rose', icon: 'text-sale', Icon: AlertCircle, role: 'alert' },
  success: { box: 'border-tint-green-line bg-tint-green', icon: 'text-tint-green-ink', Icon: CheckCircle2, role: 'status' },
  info: { box: 'border-tint-blue-line bg-tint-blue', icon: 'text-tint-blue-ink', Icon: Info, role: 'status' },
  // Something that stops the visitor for now, though nothing they did is wrong (the shop closed today).
  warning: { box: 'border-tint-amber-line bg-tint-amber', icon: 'text-tint-amber-ink', Icon: AlertTriangle, role: 'status' },
} as const;

/** Where the sticky storefront or admin header ends, as it covers the top of the viewport. */
function stickyHeaderBottom(): number {
  const header = document.querySelector('header');
  return header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
}

/**
 * A message box for form errors, confirmations and notes (DESIGN.md §7 "Notice"): the tint of its
 * tone, dark text and an icon in the tint's stroke color. An error scrolls itself into view when it
 * appears outside the viewport (e.g. at the top of a long form, after a click on its submit button).
 */
export function Notice({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: keyof typeof TONES;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const { box, icon, Icon, role } = TONES[tone];
  const ref = useRef<HTMLDivElement>(null);

  // On mount only: pages clear their error before each attempt, so every new error mounts again.
  useEffect(() => {
    const element = ref.current;
    if (tone !== 'error' || !element) return;
    const { top, bottom } = element.getBoundingClientRect();
    if (top >= stickyHeaderBottom() && bottom <= window.innerHeight) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={ref} role={role} className={cn('flex items-start gap-3 rounded-[8px] border px-4 py-3 pastel:rounded-[16px] text-[15px] leading-[1.5] text-ink', box, className)}>
      <Icon size={20} strokeWidth={2} aria-hidden="true" className={cn('mt-px shrink-0', icon)} />
      <div className="flex min-w-0 flex-col gap-0.5">
        {title && <p className="font-bold">{title}</p>}
        {children && <div>{children}</div>}
      </div>
    </div>
  );
}
