'use client';

import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import type { LatLng } from '@/lib/client/delivery-location';

// The map behind the location picker (loaded in the browser only, by location-picker.tsx): Leaflet
// with OpenStreetMap's tiles (free, no key; their licence asks for the attribution shown on the map).
// Zoom buttons, drag to pan, a draggable pin moved by dragging it or tapping the map, and optionally
// the shop. It follows its container's size, so it keeps working when the picker fills the screen.

export const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
// Emerald (--color-brand-strong); maps stay light in dark mode, like the tiles.
const INK = '#065F46';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const PIN = L.divIcon({
  className: 'ink-map-pin',
  html:
    '<svg width="34" height="44" viewBox="0 0 34 44" aria-hidden="true"><path d="M17 43c-1-3-15-17-15-27a15 15 0 0 1 30 0c0 10-14 24-15 27z" fill="#065F46" stroke="#fff" stroke-width="2"/><circle cx="17" cy="16" r="6" fill="#fff"/></svg>',
  iconSize: [34, 44],
  iconAnchor: [17, 43],
});

export interface LocationMapProps {
  /** Where the map opens when there is no pin yet. */
  start: LatLng;
  pin: LatLng | null;
  onPinChange: (pin: LatLng) => void;
  shop?: LatLng | null;
  label: string;
  /** The pin's accessible name. */
  pinLabel?: string;
  /** Filling the screen: the mouse wheel zooms too, and the pin stays in view after resizing. */
  expanded?: boolean;
  /** A circle drawn on the map (the admin's "within the city" area), which the map fits into view. */
  area?: { center: LatLng; radiusKm: number } | null;
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const toPoint = (latlng: L.LatLng): LatLng => ({ lat: round6(latlng.lat), lng: round6(latlng.lng) });

export default function LocationMap({ start, pin, onPinChange, shop, label, pinLabel = 'Delivery pin', expanded = false, area = null }: LocationMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const shopLayer = useRef<L.LayerGroup | null>(null);
  const areaLayer = useRef<L.LayerGroup | null>(null);
  const onChange = useRef(onPinChange);
  const initial = useRef({ start, pin, pinLabel });
  const pinRef = useRef(pin);

  useEffect(() => {
    onChange.current = onPinChange;
    pinRef.current = pin;
  }, [onPinChange, pin]);

  // The map, once; it re-measures itself whenever its box changes size (expand, collapse, rotate).
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const { start: first, pin: firstPin } = initial.current;
    const center = firstPin ?? first;
    const created = L.map(element, { center: [center.lat, center.lng], zoom: firstPin ? 16 : 14, scrollWheelZoom: false });
    L.tileLayer(OSM_TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(created);
    shopLayer.current = L.layerGroup().addTo(created);
    areaLayer.current = L.layerGroup().addTo(created);
    created.on('click', (event: L.LeafletMouseEvent) => onChange.current(toPoint(event.latlng)));
    const showZoom = () => element.setAttribute('data-zoom', String(created.getZoom()));
    created.on('zoomend', showZoom);
    showZoom();
    map.current = created;
    element.setAttribute('data-map-ready', 'true');

    const resized = new ResizeObserver(() => {
      created.invalidateSize();
      const current = pinRef.current;
      if (current) created.panTo([current.lat, current.lng], { animate: false });
    });
    resized.observe(element);
    return () => {
      resized.disconnect();
      created.remove();
      map.current = null;
      marker.current = null;
      shopLayer.current = null;
      areaLayer.current = null;
    };
  }, []);

  // The pin follows the value (GPS, typed coordinates, a drag); the map follows a pin placed elsewhere.
  useEffect(() => {
    const current = map.current;
    if (!current) return;
    if (!pin) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    const position = L.latLng(pin.lat, pin.lng);
    if (!marker.current) {
      const name = initial.current.pinLabel;
      const created = L.marker(position, { icon: PIN, draggable: true, keyboard: true, title: name, alt: name }).addTo(current);
      created.getElement()?.setAttribute('aria-label', name);
      created.on('dragend', () => onChange.current(toPoint(created.getLatLng())));
      marker.current = created;
    } else if (!marker.current.getLatLng().equals(position, 1e-7)) {
      marker.current.setLatLng(position);
    }
    marker.current.getElement()?.setAttribute('data-position', `${pin.lat.toFixed(6)},${pin.lng.toFixed(6)}`);
    if (!current.getBounds().pad(-0.1).contains(position)) current.setView(position, Math.max(current.getZoom(), 15));
  }, [pin]);

  // The shop.
  const shopKey = shop ? `${shop.lat},${shop.lng}` : '';
  useEffect(() => {
    const layer = shopLayer.current;
    if (!layer) return;
    layer.clearLayers();
    if (shop) {
      L.circleMarker([shop.lat, shop.lng], { radius: 7, color: '#fff', weight: 2, fillColor: INK, fillOpacity: 1, interactive: false })
        .bindTooltip('Our shop')
        .addTo(layer);
    }
    // The key stands for the shop's position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopKey]);

  // The area's circle, fitted into view when it changes (taps inside it still move the pin).
  const areaKey = area && Number.isFinite(area.radiusKm) && area.radiusKm > 0 ? `${area.center.lat},${area.center.lng},${area.radiusKm}` : '';
  useEffect(() => {
    const layer = areaLayer.current;
    const current = map.current;
    if (!layer || !current) return;
    layer.clearLayers();
    if (!area || !areaKey) return;
    const circle = L.circle([area.center.lat, area.center.lng], {
      radius: area.radiusKm * 1000,
      color: INK,
      weight: 2,
      fillColor: INK,
      fillOpacity: 0.08,
      interactive: false,
    }).addTo(layer);
    current.fitBounds(circle.getBounds(), { padding: [16, 16], maxZoom: 15 });
    // The key stands for the area.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaKey]);

  // Filling the screen, the mouse wheel zooms the map (inline it scrolls the page).
  useEffect(() => {
    const current = map.current;
    if (!current) return;
    if (expanded) current.scrollWheelZoom.enable();
    else current.scrollWheelZoom.disable();
  }, [expanded]);

  // The size lives on a wrapper: Leaflet adds its own classes to the map's element, and a className
  // change from React would wipe them (and with them Leaflet's styles: the tiles would vanish).
  return (
    <div className={cn('w-full', expanded ? 'h-full' : 'h-[300px] sm:h-[360px]')}>
      <div
        ref={container}
        role="application"
        aria-label={label}
        data-location-map
        data-expanded={expanded || undefined}
        className="z-0 h-full w-full overflow-hidden rounded-[8px] border border-line pastel:rounded-[18px]"
      />
    </div>
  );
}
