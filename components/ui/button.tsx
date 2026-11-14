import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

// Emerald & Mint buttons (DESIGN.md §7 "Buttons"). Same recipes as components/ink/button.ts, under
// shadcn's variant names: default = solid emerald, outline = 1.5px emerald, secondary = the quiet control.
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-bold no-underline transition-colors outline-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px] aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: 'bg-brand text-on-brand hover:bg-brand-hover',
        destructive: 'bg-sale text-surface hover:bg-sale-hover',
        outline: 'border-[1.5px] border-brand bg-surface text-brand-strong hover:bg-tint-brand',
        secondary: 'border-[1.5px] border-line-strong bg-surface text-ink hover:bg-paper-hover',
        ghost: 'text-ink hover:bg-paper-hover',
        link: 'text-brand-strong underline underline-offset-2 hover:text-ink',
      },
      size: {
        default: 'h-[46px] rounded-control px-5 text-[15px]',
        sm: 'h-10 rounded-control px-3.5 text-[14px]',
        lg: 'h-[50px] rounded-control px-6 text-[15px]',
        icon: 'size-11 rounded-control',
        'icon-sm': 'size-10 rounded-control',
        'icon-lg': 'size-[46px] rounded-control',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot : 'button'

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
