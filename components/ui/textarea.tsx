import * as React from 'react'

import { cn } from '@/lib/utils'

function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex field-sizing-content min-h-28 w-full rounded-[8px] pastel:rounded-[14px] border-[1.5px] border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-[1.5] sm:text-[15px] text-ink shadow-none transition-[color,box-shadow,border-color] outline-none placeholder:text-ink-muted focus-visible:border-brand-strong focus-visible:ring-2 focus-visible:ring-brand-strong/25 aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
