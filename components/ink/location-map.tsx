'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { LatLng } from '@/lib/client/delivery-location';
import { loadGoogleMaps, MAP_ID, onMapsAuthFailure, type GoogleMapsLibraries } from '@/lib/client/google-maps';

// The map behind the location picker (loaded in the browser only, by location-picker.tsx): Google Maps
// (lib/client/google-maps.ts; docs/GOOGLE_MAPS.md). Zoom buttons, a draggable pin (an Advanced Marker)
// moved by dragging it or tapping the map, optionally the shop, and the delivery area's circle, which
// the admin can resize on the map. Inline, one finger scrolls the page and two move the map
// (cooperative); filling the screen, every gesture goes to the map. Google resizes the map with its
// box. When the map can't load (no key, blocked, a key Google refuses), it says so and tells the page.

// Emerald (--color-brand-strong); maps stay light in dark mode.
const INK = '#065F46';
const PIN_SVG =
  '<svg width="34" height="44" viewBox="0 0 34 44" aria-hidden="true"><path d="M17 43c-1-3-15-17-15-27a15 15 0 0 1 30 0c0 10-14 24-15 27z" fill="#065F46" stroke="#fff" stroke-width="2"/><circle cx="17" cy="16" r="6" fill="#fff"/></svg>';

export interface LocationMapProps {
  /** Where the map opens when there is no pin yet. */
  start: LatLng;
  pin: LatLng | null;
  onPinChange: (pin: LatLng) => void;
  shop?: LatLng | null;
  label: string;
  /** The pin's accessible name. */
  pinLabel?: string;
  /** Filling the screen: every gesture moves the map, and the pin stays in view after resizing. */
  expanded?: boolean;
  /** A circle drawn on the map (the delivery area around the shop), which the map fits into view. */
  area?: { center: LatLng; radiusKm: number } | null;
  /** When given, the circle's edge can be dragged: the new radius (km, 1 decimal). */
  onAreaRadiusChange?: (radiusKm: number) => void;
  /** Told when the map can't be shown. */
  onUnavailable?: () => void;
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const toPoint = (latLng: google.maps.LatLng): LatLng => ({ lat: round6(latLng.lat()), lng: round6(latLng.lng()) });

/** An Advanced Marker's position as a point (Google gives a LatLng or a literal). */
function markerPoint(position: google.maps.marker.AdvancedMarkerElement['position']): LatLng | null {
  if (!position) return null;
  const lat = typeof position.lat === 'function' ? position.lat() : position.lat;
  const lng = typeof position.lng === 'function' ? position.lng() : position.lng;
  return { lat: round6(lat), lng: round6(lng) };
}

function pinContent(): HTMLElement {
  const element = document.createElement('div');
  element.innerHTML = PIN_SVG;
  element.style.lineHeight = '0';
  return element;
}

function shopContent(): HTMLElement {
  const element = document.createElement('div');
  Object.assign(element.style, {
    width: '14px',
    height: '14px',
    borderRadius: '50%',
    background: INK,
    border: '2px solid #fff',
    transform: 'translateY(50%)',
    pointerEvents: 'none',
  });
  return element;
}

const areaKeyOf = (area: LocationMapProps['area']) =>
  area && Number.isFinite(area.radiusKm) && area.radiusKm > 0 ? `${area.center.lat},${area.center.lng},${area.radiusKm}` : '';

export default function LocationMap({
  start,
  pin,
  onPinChange,
  shop,
  label,
  pinLabel = 'Delivery pin',
  expanded = false,
  area = null,
  onAreaRadiusChange,
  onUnavailable,
}: LocationMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const [libraries, setLibraries] = useState<GoogleMapsLibraries | null>(null);
  const [failed, setFailed] = useState(false);
  const map = useRef<google.maps.Map | null>(null);
  const marker = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const shopMarker = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const circle = useRef<google.maps.Circle | null>(null);
  const onChange = useRef(onPinChange);
  const onRadius = useRef(onAreaRadiusChange);
  const onFailure = useRef(onUnavailable);
  const initial = useRef({ start, pin, pinLabel, area, expanded, editable: Boolean(onAreaRadiusChange) });
  const pinRef = useRef(pin);
  const areaRef = useRef(area);
  // The circle's last radius set from here (metres), so Google's echo of it isn't taken for a drag.
  const appliedRadius = useRef<number | null>(null);
  // The area last fitted into view: a radius dragged on the map isn't fitted again.
  const fittedArea = useRef('');
  // Set when Google refuses the key: its objects then throw on any use, so they are dropped untouched.
  const broken = useRef(false);

  useEffect(() => {
    onChange.current = onPinChange;
    onRadius.current = onAreaRadiusChange;
    onFailure.current = onUnavailable;
    pinRef.current = pin;
    areaRef.current = area;
  }, [onPinChange, onAreaRadiusChange, onUnavailable, pin, area]);

  // Google Maps, once; a key Google refuses later also takes the map away. Google calls that after it
  // has built the map, and from then on its map and markers throw when touched (a new pin, the shop
  // moved), which would take the whole page down: they are forgotten, never cleaned up.
  useEffect(() => {
    let active = true;
    const fail = () => {
      if (!active) return;
      broken.current = true;
      map.current = null;
      marker.current = null;
      shopMarker.current = null;
      circle.current = null;
      setLibraries(null);
      setFailed(true);
      onFailure.current?.();
    };
    loadGoogleMaps().then((loaded) => active && !broken.current && setLibraries(loaded), fail);
    const stop = onMapsAuthFailure(fail);
    return () => {
      active = false;
      stop();
    };
  }, []);

  // The map itself, once the libraries are in.
  useEffect(() => {
    const element = container.current;
    if (!libraries || !element) return;
    const { start: first, pin: firstPin, area: firstArea, expanded: big, editable } = initial.current;
    const created = new libraries.maps.Map(element, {
      center: firstPin ?? first,
      zoom: firstPin ? 16 : 14,
      mapId: MAP_ID,
      gestureHandling: big ? 'greedy' : 'cooperative',
      zoomControl: true,
      cameraControl: false,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      clickableIcons: false,
    });
    const listeners: google.maps.MapsEventListener[] = [];
    listeners.push(
      created.addListener('click', (event: google.maps.MapMouseEvent) => {
        if (event.latLng) onChange.current(toPoint(event.latLng));
      }),
    );
    const showZoom = () => element.setAttribute('data-zoom', String(created.getZoom()));
    listeners.push(created.addListener('zoom_changed', showZoom));
    showZoom();

    const ring = new libraries.maps.Circle({
      map: null,
      strokeColor: INK,
      strokeWeight: 2,
      fillColor: INK,
      fillOpacity: 0.08,
      clickable: false,
      editable,
    });
    const radiusListener = ring.addListener('radius_changed', () => {
      const metres = ring.getRadius();
      if (appliedRadius.current !== null && Math.abs(metres - appliedRadius.current) < 1) return;
      const km = Math.round(metres / 100) / 10;
      if (km > 0) {
        fittedArea.current = areaKeyOf(areaRef.current ? { ...areaRef.current, radiusKm: km } : null);
        onRadius.current?.(km);
      }
    });
    // Only the radius is the admin's to drag: the centre is the shop.
    const centreListener = ring.addListener('center_changed', () => {
      const centre = areaRef.current?.center;
      const now = ring.getCenter();
      if (centre && now && (Math.abs(now.lat() - centre.lat) > 1e-9 || Math.abs(now.lng() - centre.lng) > 1e-9)) ring.setCenter(centre);
    });
    circle.current = ring;
    map.current = created;

    // Open on the delivery area when there is one.
    if (firstArea && areaKeyOf(firstArea)) {
      appliedRadius.current = firstArea.radiusKm * 1000;
      ring.setOptions({ center: firstArea.center, radius: firstArea.radiusKm * 1000, map: created });
      const bounds = ring.getBounds();
      if (bounds) created.fitBounds(bounds, 16);
      fittedArea.current = areaKeyOf(firstArea);
    }
    listeners.push(radiusListener, centreListener);
    const ready = created.addListener('idle', () => {
      ready.remove();
      element.setAttribute('data-map-ready', 'true');
    });
    listeners.push(ready);

    // Bigger or smaller box (expand, collapse, rotate): Google redraws; the pin stays in view.
    const resized = new ResizeObserver(() => {
      const current = pinRef.current;
      if (current) created.panTo(current);
    });
    resized.observe(element);
    return () => {
      resized.disconnect();
      if (!broken.current) {
        listeners.forEach((listener) => listener.remove());
        ring.setMap(null);
        if (marker.current) marker.current.map = null;
        if (shopMarker.current) shopMarker.current.map = null;
      }
      map.current = null;
      marker.current = null;
      shopMarker.current = null;
      circle.current = null;
    };
  }, [libraries]);

  // The pin follows the value (GPS, typed coordinates, a drag); the map follows a pin placed elsewhere.
  useEffect(() => {
    const current = map.current;
    if (!libraries || !current) return;
    if (!pin) {
      if (marker.current) marker.current.map = null;
      marker.current = null;
      return;
    }
    if (!marker.current) {
      const name = initial.current.pinLabel;
      const created = new libraries.marker.AdvancedMarkerElement({ map: current, position: pin, gmpDraggable: true, title: name, content: pinContent() });
      created.setAttribute('data-pin-label', name);
      created.addEventListener('gmp-dragend', () => {
        const moved = markerPoint(created.position);
        if (moved) onChange.current(moved);
      });
      marker.current = created;
    } else {
      const now = markerPoint(marker.current.position);
      if (!now || now.lat !== pin.lat || now.lng !== pin.lng) marker.current.position = pin;
    }
    marker.current.setAttribute('data-position', `${pin.lat.toFixed(6)},${pin.lng.toFixed(6)}`);
    const bounds = current.getBounds();
    if (bounds && !bounds.contains(pin)) {
      current.panTo(pin);
      if ((current.getZoom() ?? 0) < 15) current.setZoom(15);
    }
  }, [pin, libraries]);

  // The shop.
  const shopKey = shop ? `${shop.lat},${shop.lng}` : '';
  useEffect(() => {
    const current = map.current;
    if (!libraries || !current) return;
    if (shopMarker.current) shopMarker.current.map = null;
    shopMarker.current = null;
    if (shop) {
      const created = new libraries.marker.AdvancedMarkerElement({ map: current, position: shop, title: 'Our shop', content: shopContent() });
      // Only a marker: a tap on it reaches the map and moves the pin there, as anywhere else.
      created.style.pointerEvents = 'none';
      shopMarker.current = created;
    }
    // The key stands for the shop's position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopKey, libraries]);

  // The area's circle, fitted into view when it changes (taps inside it still move the pin).
  const areaKey = areaKeyOf(area);
  useEffect(() => {
    const ring = circle.current;
    const current = map.current;
    if (!libraries || !ring || !current) return;
    if (!area || !areaKey) {
      ring.setMap(null);
      return;
    }
    appliedRadius.current = area.radiusKm * 1000;
    ring.setOptions({ center: area.center, radius: area.radiusKm * 1000, map: current });
    if (fittedArea.current !== areaKey) {
      const bounds = ring.getBounds();
      if (bounds) current.fitBounds(bounds, 16);
      fittedArea.current = areaKey;
    }
    // The key stands for the area.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaKey, libraries]);

  // Filling the screen, every gesture goes to the map (inline, one finger scrolls the page).
  useEffect(() => {
    map.current?.setOptions({ gestureHandling: expanded ? 'greedy' : 'cooperative' });
  }, [expanded, libraries]);

  return (
    <div className={cn('w-full', expanded ? 'h-full' : 'h-[300px] sm:h-[360px]')}>
      {failed ? (
        <div
          role="status"
          data-map-unavailable
          className="flex h-full items-center justify-center rounded-[8px] border border-line bg-paper px-4 text-center text-[15px] text-ink-soft pastel:rounded-[18px]"
        >
          The map couldn&apos;t load. You can still use your current location or enter the coordinates.
        </div>
      ) : (
        // Google fills this box with its own elements; React only ever changes its data attributes.
        <div
          ref={container}
          role="application"
          aria-label={label}
          data-location-map
          data-expanded={expanded || undefined}
          className="h-full w-full overflow-hidden rounded-[8px] border border-line bg-paper pastel:rounded-[18px]"
        />
      )}
    </div>
  );
}
