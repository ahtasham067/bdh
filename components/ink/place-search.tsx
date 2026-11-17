'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// The checkout's place search (added after the port): type a city, area or street and pick one of the
// places in Pakistan Google suggests (asked through /api/places, so the key stays on the server). The
// pick gives the delivery pin, the place's address and its city. The map below stays for fine-tuning.

export interface PickedPlace {
  /** "Farid Town, Sahiwal, Punjab, Pakistan": what the customer picked. */
  label: string;
  address: string;
  city: string | null;
  lat: number;
  lng: number;
}

interface Suggestion {
  placeId: string;
  label: string;
  main: string;
  secondary: string;
}

const newSession = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `s-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function PlaceSearch({ onPick, id, label = 'Search your city or area' }: { onPick: (place: PickedPlace) => void; id?: string; label?: string }) {
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  const listId = `${inputId}-list`;
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // One session per search, from the first letter to the pick (Google bills a search as one).
  const session = useRef(newSession());
  // What the customer typed (not a picked place's name), and the search the suggestions answer.
  const [typed, setTyped] = useState(false);
  const [answered, setAnswered] = useState('');

  // Suggestions after a short pause in typing.
  useEffect(() => {
    const query = text.trim();
    if (!typed || query.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/places/autocomplete?q=${encodeURIComponent(query)}&session=${session.current}`, { signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          setMessage(typeof data?.message === 'string' ? data.message : "Place search isn't working right now. Please set your location on the map.");
          setSuggestions([]);
          return;
        }
        setMessage('');
        setSuggestions(Array.isArray(data?.suggestions) ? data.suggestions : []);
        setAnswered(query);
        setActive(-1);
        setOpen(true);
      } catch {
        // Aborted by the next keystroke.
      }
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [text, typed]);

  const pick = async (suggestion: Suggestion) => {
    setOpen(false);
    setBusy(true);
    setText(suggestion.label);
    setTyped(false);
    try {
      const response = await fetch(`/api/places/${encodeURIComponent(suggestion.placeId)}?session=${session.current}`);
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.lat !== 'number' || typeof data?.lng !== 'number') {
        setMessage(typeof data?.message === 'string' ? data.message : 'That place could not be found. Please search again.');
        return;
      }
      setMessage('');
      onPick({ label: suggestion.label, address: String(data.address ?? suggestion.label), city: data.city ?? null, lat: data.lat, lng: data.lng });
    } finally {
      setBusy(false);
      session.current = newSession();
    }
  };

  const showList = open && suggestions.length > 0;
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-[15px] font-bold text-ink">
        {label}
      </label>
      <div className="relative">
        <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted" />
        <Input
          id={inputId}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={text}
          placeholder="e.g. Farid Town, Sahiwal"
          className="pl-10"
          onChange={(event) => {
            setTyped(true);
            setText(event.target.value);
            if (event.target.value.trim().length < 2) setSuggestions([]);
          }}
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={(event) => {
            if (!showList) return;
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((current) => Math.min(suggestions.length - 1, current + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((current) => Math.max(0, current - 1));
            } else if (event.key === 'Enter' && active >= 0) {
              event.preventDefault();
              void pick(suggestions[active]);
            } else if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        {showList && (
          <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-[14px] border border-line bg-surface shadow-(--shadow-card)">
            <ul id={listId} role="listbox" aria-label="Places" className="max-h-72 overflow-y-auto py-1">
              {suggestions.map((suggestion, index) => (
                <li
                  key={suggestion.placeId}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    void pick(suggestion);
                  }}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-start gap-2.5 px-3 py-2 text-[15px]',
                    index === active ? 'bg-paper-hover' : 'hover:bg-paper-hover',
                  )}
                >
                  <MapPin size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-muted" />
                  <span className="flex min-w-0 flex-col">
                    <span className="font-bold text-ink">{suggestion.main || suggestion.label}</span>
                    {suggestion.secondary && <span className="text-[13px] text-ink-muted">{suggestion.secondary}</span>}
                  </span>
                </li>
              ))}
            </ul>
            {/* Google's terms: Places suggestions carry the "Google Maps" attribution, untranslated. */}
            <p translate="no" className="border-t border-line px-3 py-1.5 text-right font-sans text-[12px] font-normal text-ink-muted">
              Google Maps
            </p>
          </div>
        )}
      </div>
      {busy && <p className="text-[14px] text-ink-muted">Finding the place…</p>}
      {open && !busy && typed && answered === text.trim() && suggestions.length === 0 && !message && (
        <p className="text-[14px] text-ink-muted">No places found. Try another spelling, or set the pin on the map.</p>
      )}
      {message && <p className="text-[14px] text-sale">{message}</p>}
    </div>
  );
}
