'use client';

import { useId, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { listedCity, type DeliveryCity } from '@/lib/delivery-cities';
import { cn } from '@/lib/utils';

// The City field of every address form (checkout, the manual order page, the admin's order page and
// delivery charges): the cities it is given, the shop's city list (Leopards' own cities, by Leopards'
// names; hooks/use-delivery-cities.ts), searchable by name (case, dots and spaces aside), on the shadcn
// Popover + Command (cmdk): type to narrow the list, arrows and Enter to choose, Esc to close. `value` is
// the city's name as the list writes it; a value not on the list shows as not chosen.

export const NO_CITY_FOUND = 'No city found. Choose the nearest city.';
export const NO_CITIES = 'No cities yet.';

/** The NativeSelect look (components/ink/form.tsx) on a button, the storefront's rounder shape included. */
const trigger =
  'flex min-h-11 w-full items-center gap-2 rounded-[8px] pastel:rounded-[14px] border-[1.5px] border-line-strong bg-surface py-1.5 pl-3.5 pr-3 text-left text-[16px] text-ink outline-none transition-colors sm:text-[15px] focus-visible:border-brand-strong focus-visible:ring-2 focus-visible:ring-brand-strong/25 disabled:opacity-50 aria-invalid:border-sale';
const panel = 'w-(--radix-popover-trigger-width) min-w-[260px] p-0';
/** 16px on phones, so iOS doesn't zoom into the search box. */
const search = 'h-11 text-[16px] sm:text-[15px]';
const item = 'min-h-11 gap-3 px-3 text-[15px] text-ink';

/** Matches a city whose name contains what was typed (case, dots and extra spaces aside); a name starting with it first. */
function byText(_value: string, typed: string, keywords?: string[]): number {
  const squash = (text: string) => text.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  const wanted = squash(typed);
  if (wanted === '') return 1;
  const name = squash(keywords?.[0] ?? '');
  if (name.startsWith(wanted)) return 1;
  return name.includes(wanted) ? 0.5 : 0;
}

export function CityPicker({
  id,
  cities,
  value,
  onChange,
  invalid = false,
  describedBy,
  placeholder = 'Choose your city',
  disabled = false,
}: {
  id?: string;
  /** The cities to choose from: the shop's city list (or, for the origin, Leopards' origin cities). */
  cities: readonly DeliveryCity[];
  value: string;
  onChange: (city: string) => void;
  invalid?: boolean;
  describedBy?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const chosen = listedCity(value, cities);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-haspopup="listbox"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={trigger}
        >
          <span className={cn('min-w-0 grow truncate', !chosen && 'text-ink-muted')}>{chosen ? chosen.name : placeholder}</span>
          <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ink-muted" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={panel}>
        <Command filter={byText}>
          <CommandInput placeholder="Search cities..." aria-label="Search cities" className={search} />
          <CommandList id={listId}>
            <CommandEmpty>{cities.length === 0 ? NO_CITIES : NO_CITY_FOUND}</CommandEmpty>
            <CommandGroup>
              {cities.map((city) => {
                const selected = chosen?.name === city.name;
                return (
                  <CommandItem
                    key={city.name}
                    value={city.name}
                    keywords={[city.name]}
                    aria-checked={selected}
                    onSelect={() => {
                      onChange(city.name);
                      setOpen(false);
                    }}
                    className={item}
                  >
                    <Check aria-hidden="true" className={cn('size-4 shrink-0 text-brand-strong', selected ? 'opacity-100' : 'opacity-0')} />
                    <span className="min-w-0 grow truncate">{city.name}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
