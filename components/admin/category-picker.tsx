'use client';

import { useId, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { inkLink } from '@/components/ink/button';
import { cn } from '@/lib/utils';

// Searchable category pickers for the admin, on the shadcn Popover + Command (cmdk): type to narrow
// the list, arrows and Enter to choose, Esc to close. `CategoryCombobox` picks one category (the
// product form); `CategoryMultiSelect` any number of them, none meaning every category (the export).

export interface PickerCategory {
  id: number;
  name: string;
}

export const NO_CATEGORY_FOUND = 'No category found.';

/** The NativeSelect look (components/ink/form.tsx) on a button. */
const trigger =
  'flex min-h-11 w-full items-center gap-2 rounded-[8px] border-[1.5px] border-line-strong bg-surface py-1.5 pl-3.5 pr-3 text-left text-[16px] text-ink outline-none transition-colors sm:text-[15px] focus-visible:border-brand-strong focus-visible:ring-2 focus-visible:ring-brand-strong/25 disabled:opacity-50';
/** As wide as the trigger (the full width on phones), never narrower than a short name needs. */
const panel = 'w-(--radix-popover-trigger-width) min-w-[240px] p-0';
/** 16px on phones, so iOS doesn't zoom into the search box. */
const search = 'h-11 text-[16px] sm:text-[15px]';
const item = 'min-h-11 gap-3 px-3 text-[15px] text-ink';

/** Matches a category whose name contains what was typed (case aside), as a plain search would. */
function byName(_value: string, typed: string, keywords?: string[]): number {
  const wanted = typed.trim().toLowerCase();
  return wanted === '' || (keywords ?? []).join(' ').toLowerCase().includes(wanted) ? 1 : 0;
}

/** The words of a picker for something other than categories (the product form's brand). */
export interface PickerWords {
  /** "Choose a brand". */
  choose: string;
  /** "No brands yet". */
  noneYet: string;
  /** "Search brands...". */
  search: string;
  /** "No brand found." */
  notFound: string;
  /** An item that clears the choice ("No brand"); without it, one must be chosen. */
  clear?: string;
}

const CATEGORY_WORDS: PickerWords = { choose: 'Choose a category', noneYet: 'No categories yet', search: 'Search categories', notFound: NO_CATEGORY_FOUND };

/** One category (or brand, with `words`), chosen from a searchable list; `value` is its id (as text), '' for none yet. */
export function CategoryCombobox({
  id,
  categories,
  value,
  onChange,
  words = CATEGORY_WORDS,
}: {
  id?: string;
  categories: PickerCategory[];
  value: string;
  onChange: (categoryId: string) => void;
  words?: PickerWords;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const chosen = categories.find((category) => String(category.id) === value);
  const placeholder = categories.length === 0 ? words.noneYet : value === '' && words.clear ? words.clear : words.choose;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button id={id} type="button" role="combobox" aria-expanded={open} aria-controls={listId} aria-haspopup="listbox" className={trigger}>
          <span className={cn('min-w-0 grow truncate', !chosen && 'text-ink-muted')}>{chosen?.name ?? placeholder}</span>
          <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ink-muted" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={panel}>
        <Command filter={byName}>
          <CommandInput placeholder={`${words.search}...`} aria-label={words.search} className={search} />
          <CommandList id={listId}>
            <CommandEmpty>{words.notFound}</CommandEmpty>
            <CommandGroup>
              {words.clear && (
                <CommandItem
                  value="none"
                  keywords={[words.clear]}
                  aria-checked={value === ''}
                  onSelect={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  className={item}
                >
                  <Check aria-hidden="true" className={cn('size-4 text-brand-strong', value === '' ? 'opacity-100' : 'opacity-0')} />
                  <span className="min-w-0 grow truncate text-ink-muted">{words.clear}</span>
                </CommandItem>
              )}
              {categories.map((category) => {
                const selected = String(category.id) === value;
                return (
                  <CommandItem
                    key={category.id}
                    value={String(category.id)}
                    keywords={[category.name]}
                    aria-checked={selected}
                    onSelect={() => {
                      onChange(String(category.id));
                      setOpen(false);
                    }}
                    className={item}
                  >
                    <Check aria-hidden="true" className={cn('size-4 text-brand-strong', selected ? 'opacity-100' : 'opacity-0')} />
                    <span className="min-w-0 grow truncate">{category.name}</span>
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

/** What the multi-select's button says: every category, the names, or how many. */
export function chosenCategoriesText(names: string[]): string {
  if (names.length === 0) return 'All categories';
  if (names.length <= 2) return names.join(', ');
  return `${names.length} categories`;
}

/**
 * Any number of categories, by name (none: every category). The chosen ones also show below the
 * button, each removable, with "Clear" to start again.
 */
export function CategoryMultiSelect({
  id,
  categories,
  value,
  onChange,
}: {
  id?: string;
  categories: PickerCategory[];
  value: string[];
  onChange: (names: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  // In the shop's order, so the chips and the file read the same way whatever order they were picked in.
  const ordered = (names: string[]) => [
    ...categories.map((category) => category.name).filter((name) => names.includes(name)),
    ...names.filter((name) => !categories.some((category) => category.name === name)),
  ];
  const toggle = (name: string) => onChange(ordered(value.includes(name) ? value.filter((entry) => entry !== name) : [...value, name]));

  return (
    <div className="flex flex-col gap-2.5">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button id={id} type="button" role="combobox" aria-expanded={open} aria-controls={listId} aria-haspopup="listbox" className={trigger}>
            <span className={cn('min-w-0 grow truncate', value.length === 0 && 'text-ink-soft')}>{chosenCategoriesText(value)}</span>
            <ChevronDown size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ink-muted" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className={panel}>
          <Command filter={byName}>
            <CommandInput placeholder="Search categories..." aria-label="Search categories" className={search} />
            <CommandList id={listId} aria-multiselectable="true">
              <CommandEmpty>{NO_CATEGORY_FOUND}</CommandEmpty>
              <CommandGroup>
                {categories.map((category) => {
                  const selected = value.includes(category.name);
                  return (
                    <CommandItem
                      key={category.id}
                      value={String(category.id)}
                      keywords={[category.name]}
                      aria-checked={selected}
                      onSelect={() => toggle(category.name)}
                      className={item}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'flex size-[18px] shrink-0 items-center justify-center rounded-[4px] border-[1.5px]',
                          selected ? 'border-brand bg-brand text-on-brand' : 'border-line-strong bg-surface',
                        )}
                      >
                        {selected && <Check strokeWidth={3} className="size-3 text-on-brand" />}
                      </span>
                      <span className="min-w-0 grow truncate">{category.name}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
            <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2">
              <span className="text-[14px] text-ink-muted">{value.length === 0 ? 'None chosen: every category' : `${value.length} chosen`}</span>
              <button type="button" onClick={() => onChange([])} disabled={value.length === 0} className={cn(inkLink, 'text-[15px] disabled:opacity-50')}>
                Clear
              </button>
            </div>
          </Command>
        </PopoverContent>
      </Popover>
      {value.length > 0 && (
        <ul aria-label="Chosen categories" className="flex flex-wrap items-center gap-2">
          {value.map((name) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => toggle(name)}
                aria-label={`Remove ${name}`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-tint-brand-line bg-tint-brand py-1 pl-3 pr-2 text-[14px] font-bold text-ink transition-colors hover:bg-paper-hover outline-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {name}
                <X size={15} strokeWidth={2.5} aria-hidden="true" className="text-ink-muted" />
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => onChange([])} className={cn(inkLink, 'px-1 text-[14px]')}>
              Clear
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
