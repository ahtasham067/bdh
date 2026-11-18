'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { LocateFixed, Maximize2, Minimize2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { inkButton, inkLink } from '@/components/ink/button';
import { cn } from '@/lib/utils';
import {
  accuracyNote,
  currentPosition,
  isRoughAccuracy,
  NO_MAP_LOCATION_MESSAGES,
  parseLocationText,
  recallPin,
  rememberPin,
  type LatLng,
} from '@/lib/client/delivery-location';
import type { LocationMapProps } from './location-map';

// A location on a map: "Use my current location" (the device's GPS), a draggable pin, a tap on the
// map, or coordinates / a Google Maps link typed in. The map can fill the screen ("Expand map") and
// go back. Used for the delivery pin at checkout and on admin phone orders, and for the shop's
// location in Settings. The map (Google Maps) loads in the browser only; without it the GPS button and
// the typed location still work, and the page is told (onUnavailable).

const LocationMap = dynamic<LocationMapProps>(() => import('./location-map'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[300px] items-center justify-center rounded-[8px] border border-line bg-paper text-[14px] text-ink-muted sm:min-h-[360px] pastel:rounded-[18px]">
      Loading map…
    </div>
  ),
});

export interface LocationPickerProps {
  value: LatLng | null;
  onChange: (value: LatLng) => void;
  /** Where the map opens without a pin. */
  start: LatLng;
  shop?: LatLng | null;
  /** Remember the pin on this device under this key (and offer it next time). */
  rememberKey?: string;
  mapLabel: string;
  /** The pin's accessible name (default "Delivery pin"). */
  pinLabel?: string;
  /** Offer "Enter coordinates or a Google Maps link" (off where the page has its own field). */
  manualEntry?: boolean;
  /** Shown under the map: the distance and charge, or what is wrong. */
  children?: ReactNode;
  /** A circle drawn on the map (the delivery area around the shop). */
  area?: { center: LatLng; radiusKm: number } | null;
  /** Told whether the map failed to load (the page can then go on without a pin). */
  onUnavailable?: (unavailable: boolean) => void;
  /** Lets the circle's edge be dragged on the map: the new radius in km (the admin's delivery area). */
  onAreaRadiusChange?: (radiusKm: number) => void;
}

export function LocationPicker({
  value,
  onChange,
  start,
  shop,
  rememberKey,
  mapLabel,
  pinLabel,
  manualEntry = true,
  children,
  area = null,
  onUnavailable,
  onAreaRadiusChange,
}: LocationPickerProps) {
  // What the picker last said, and how to say it when the map couldn't load (no pin to drag or check).
  const [note, setNote] = useState<{ map: string; noMap?: string } | null>(null);
  const say = (map: string, noMap?: string) => setNote({ map, noMap });
  const [locating, setLocating] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // The map couldn't load: nothing to expand, drag or check, only the GPS button and typed coordinates.
  const [mapDown, setMapDown] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState('');
  const recalled = useRef(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const typedId = useId();

  // A pin used before on this device, when there is none yet.
  useEffect(() => {
    if (recalled.current || !rememberKey) return;
    recalled.current = true;
    if (value) return;
    const last = recallPin(rememberKey);
    if (last) {
      onChange(last);
      setNote({
        map: 'Using your last delivery location on this device. Drag the pin if this order goes elsewhere.',
        noMap: 'Using your last delivery location on this device. Enter another below if this order goes elsewhere.',
      });
    }
  }, [rememberKey, value, onChange]);

  useEffect(() => {
    if (rememberKey && value) rememberPin(rememberKey, value);
  }, [rememberKey, value]);

  // Full screen: Esc goes back, the page behind doesn't scroll, and focus stays on the toggle.
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    const overflow = document.body.style.overflow;
    const button = toggle.current;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', close);
    button?.focus();
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', close);
      button?.focus();
    };
  }, [expanded]);

  const locate = async () => {
    setLocating(true);
    say('Finding your location…');
    const result = await currentPosition();
    setLocating(false);
    if (!result.ok) {
      say(result.message, NO_MAP_LOCATION_MESSAGES[result.reason]);
      return;
    }
    // Too rough to price a delivery by: the customer places the pin instead.
    if (!isRoughAccuracy(result.accuracy)) onChange(result.location);
    say(accuracyNote(result.accuracy), accuracyNote(result.accuracy, false));
  };

  // Stable, so the map's effects don't start again on every render.
  const reportUnavailable = useRef(onUnavailable);
  useEffect(() => {
    reportUnavailable.current = onUnavailable;
  }, [onUnavailable]);
  const unavailable = useCallback(() => {
    setMapDown(true);
    setExpanded(false);
    reportUnavailable.current?.(true);
  }, []);

  const moved = (pin: LatLng) => {
    onChange(pin);
    say('Pin set on the map.');
  };

  const applyTyped = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    const parsed = parseLocationText(typed);
    if (!parsed.ok) {
      setTypedError(parsed.message);
      return;
    }
    setTypedError('');
    onChange(parsed.point);
    say('Location set from what you entered. Check the pin on the map.', 'Location set from what you entered.');
  };

  return (
    <div
      className={cn('flex flex-col gap-3', expanded && 'fixed inset-0 z-50 bg-surface p-3 sm:p-5')}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded || undefined}
      aria-label={expanded ? mapLabel : undefined}
    >
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={locate} disabled={locating} className={inkButton({ tone: 'outline', size: 'md' })}>
          <LocateFixed size={18} aria-hidden="true" />
          {locating ? 'Finding your location…' : 'Use my current location'}
        </button>
        {!mapDown && (
          <button
            ref={toggle}
            type="button"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            className={inkButton({ tone: expanded ? 'solid' : 'outline', size: 'md' })}
          >
            {expanded ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
            {expanded ? 'Exit full map' : 'Expand map'}
          </button>
        )}
      </div>
      {!mapDown && <p className="text-[14px] text-ink-muted">Drag the pin, or tap the map where it should be. Use + and − to zoom.</p>}
      <div className={cn(expanded && 'min-h-0 flex-1')}>
        <LocationMap
          start={start}
          pin={value}
          onPinChange={moved}
          shop={shop}
          label={mapLabel}
          pinLabel={pinLabel}
          expanded={expanded}
          area={area}
          onAreaRadiusChange={onAreaRadiusChange}
          onUnavailable={unavailable}
        />
      </div>
      <div aria-live="polite" className="flex flex-col gap-1 text-[15px]">
        {note && <p className="text-ink-soft">{mapDown ? (note.noMap ?? note.map) : note.map}</p>}
        {children}
      </div>
      {manualEntry && !expanded && (
        // Not a <form>: the picker sits inside the checkout form.
        <div className="flex flex-col gap-2">
          <label htmlFor={typedId} className="text-[14px] font-bold text-ink">
            Or enter coordinates or paste a Google Maps link
          </label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={typedId}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyTyped(event);
              }}
              placeholder="30.651159, 73.1114"
              aria-invalid={Boolean(typedError) || undefined}
              aria-describedby={typedError ? `${typedId}-error` : undefined}
              className="min-w-0 flex-1 basis-[220px]"
            />
            <button type="button" onClick={applyTyped} className={inkButton({ tone: 'outline', size: 'md' })}>
              Use this location
            </button>
          </div>
          {typedError && (
            <p id={`${typedId}-error`} className="text-[14px] text-sale">
              {typedError}
            </p>
          )}
          <p className="text-[13px] text-ink-muted">
            In Google Maps, press and hold the spot, then copy the numbers shown.{' '}
            <a href="https://support.google.com/maps/answer/18539" target="_blank" rel="noreferrer" className={inkLink}>
              How
            </a>
          </p>
        </div>
      )}
    </div>
  );
}
