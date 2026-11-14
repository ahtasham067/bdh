import * as React from 'react'

import { cn } from '@/lib/utils'

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        // Emerald & Mint input (DESIGN.md §7 "Forms"): 46px, 1.5px line-strong, radius 8, 15px text
        // (16px on phones, where iOS Safari zooms into anything smaller on focus). Radius 14 on the pastel skin.
        'h-[46px] w-full min-w-0 rounded-[8px] pastel:rounded-[14px] border-[1.5px] border-line-strong bg-surface px-3.5 text-[16px] text-ink shadow-none sm:text-[15px] transition-[color,box-shadow,border-color] outline-none placeholder:text-ink-muted selection:bg-brand selection:text-on-brand file:mr-3 file:inline-flex file:h-8 file:items-center file:self-center file:rounded-[8px] file:border-0 file:bg-tint-stone file:px-3 file:text-[14px] file:font-bold file:text-ink disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
        'focus-visible:border-brand-strong focus-visible:ring-2 focus-visible:ring-brand-strong/25',
        'aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
