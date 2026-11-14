'use client';

import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useSyncExternalStore } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { inkButton } from '@/components/ink/button';
import { cn } from '@/lib/utils';

// Light, dark or the device's setting (DESIGN.md "Dark mode"). next-themes knows the choice only in
// the browser, so the controls show it once mounted (the server renders no choice).

const THEMES: { value: 'light' | 'dark' | 'system'; label: string; icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'Device setting', icon: Monitor },
];

const noSubscription = () => () => {};
const useMounted = () => useSyncExternalStore(noSubscription, () => true, () => false);

function useThemeChoice() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();
  const current = mounted ? (THEMES.find((entry) => entry.value === theme) ?? THEMES[2]) : null;
  return { mounted, current, dark: mounted && resolvedTheme === 'dark', setTheme };
}

/** The header's theme button: a sun or a moon, opening Light / Dark / Device setting. */
export function ThemeMenu({ className }: { className?: string }) {
  const { mounted, current, dark, setTheme } = useThemeChoice();
  const Icon = dark ? Moon : Sun;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={current ? `Theme: ${current.label}` : 'Theme'}
        className={inkButton({ tone: 'control', size: 'md', className: cn('w-[46px] px-0', className) })}
      >
        {mounted ? <Icon size={20} strokeWidth={2} aria-hidden="true" /> : <span className="size-5" aria-hidden="true" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel className="text-[13px] font-bold text-ink-muted">Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current?.value ?? ''} onValueChange={setTheme}>
          {THEMES.map(({ value, label, icon: ItemIcon }) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              className="min-h-10 rounded-[8px] py-2 text-[15px] text-ink focus:bg-paper-hover focus:text-ink"
            >
              <ItemIcon size={17} strokeWidth={2} aria-hidden="true" className="text-ink-muted" />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The same choice as three buttons, for the phone menu. */
export function ThemeChoices({ className }: { className?: string }) {
  const { current, setTheme } = useThemeChoice();
  return (
    <div role="group" aria-label="Theme" className={cn('flex flex-wrap gap-2', className)}>
      {THEMES.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          aria-pressed={current?.value === value}
          onClick={() => setTheme(value)}
          className={inkButton({ tone: 'control', size: 'pill', className: 'gap-2 px-4' })}
        >
          <Icon size={17} strokeWidth={2} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}
