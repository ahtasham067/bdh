// A stand-in for the Google Maps JavaScript API, served for maps.googleapis.com/maps/api/js by
// e2e/support.ts (stubGoogleMaps), so the browser tests run offline and predictably. It has just what
// components/ink/location-map.tsx uses: Map (Web Mercator, 256-pixel tiles, zoom buttons named like
// Google's, a tap gives the point under it), Circle (an editable edge handle), AdvancedMarkerElement
// (an element; draggable with the mouse or a finger, firing gmp-dragend) and LatLng / LatLngBounds.
// The map's element records the gesture handling (data-gesture-handling) so tests can read it.
// With window.__fakeGoogleMapsAuthFailure set first, it calls gm_authFailure after loading, as Google
// does for a key it refuses; from then on a marker's position or map can't be set (a TypeError, as
// Google's own throw once it has refused the key).
(() => {
  const script = document.currentScript;
  const source = new URL(script.src);
  const TILE = 256;
  const google = (window.google = window.google || {});
  const maps = (google.maps = google.maps || {});

  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  let keyRefused = false;
  const alive = () => {
    if (keyRefused) throw new TypeError("Cannot read properties of undefined (reading 'get')");
  };

  class LatLng {
    constructor(lat, lng) {
      if (typeof lat === 'object') ({ lat, lng } = lat);
      this._lat = Number(lat);
      this._lng = Number(lng);
    }
    lat() {
      return this._lat;
    }
    lng() {
      return this._lng;
    }
    toJSON() {
      return { lat: this._lat, lng: this._lng };
    }
  }
  const point = (value) => (value instanceof LatLng ? value : new LatLng(value));

  class LatLngBounds {
    constructor(sw, ne) {
      this.sw = point(sw);
      this.ne = point(ne);
    }
    contains(value) {
      const p = point(value);
      return p.lat() >= this.sw.lat() && p.lat() <= this.ne.lat() && p.lng() >= this.sw.lng() && p.lng() <= this.ne.lng();
    }
    getCenter() {
      return new LatLng((this.sw.lat() + this.ne.lat()) / 2, (this.sw.lng() + this.ne.lng()) / 2);
    }
  }

  /** MVC-style listeners: addListener(name, fn) → { remove }. */
  class Events {
    constructor() {
      this._listeners = {};
    }
    addListener(name, handler) {
      (this._listeners[name] ||= new Set()).add(handler);
      return { remove: () => this._listeners[name]?.delete(handler) };
    }
    _trigger(name, ...args) {
      for (const handler of [...(this._listeners[name] || [])]) handler(...args);
    }
  }

  // Web Mercator, in world pixels at a zoom.
  const worldX = (lng, zoom) => ((lng + 180) / 360) * TILE * 2 ** zoom;
  const worldY = (lat, zoom) => {
    const s = Math.sin(toRadians(lat));
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * TILE * 2 ** zoom;
  };
  const lngAt = (x, zoom) => (x / (TILE * 2 ** zoom)) * 360 - 180;
  const latAt = (y, zoom) => {
    const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** zoom);
    return (180 / Math.PI) * Math.atan(Math.sinh(n));
  };

  class FakeMap extends Events {
    constructor(element, options = {}) {
      super();
      this.element = element;
      this.center = point(options.center || { lat: 0, lng: 0 });
      this.zoom = options.zoom ?? 12;
      this.overlays = new Set();
      element.style.position = 'relative';
      const surface = document.createElement('div');
      surface.setAttribute('data-fake-map-surface', '');
      Object.assign(surface.style, { position: 'absolute', inset: '0', background: '#e8eee9', overflow: 'hidden', touchAction: 'none' });
      element.appendChild(surface);
      this.surface = surface;

      const controls = document.createElement('div');
      controls.setAttribute('data-fake-overlay', '');
      Object.assign(controls.style, { position: 'absolute', right: '8px', bottom: '8px', display: 'flex', flexDirection: 'column', gap: '2px', zIndex: '5' });
      for (const [name, step] of [
        ['Zoom in', 1],
        ['Zoom out', -1],
      ]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-label', name);
        button.title = name;
        button.textContent = step > 0 ? '+' : '−';
        Object.assign(button.style, { width: '32px', height: '32px', background: '#fff' });
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          this.setZoom(this.zoom + step);
        });
        controls.appendChild(button);
      }
      element.appendChild(controls);

      surface.addEventListener('click', (event) => {
        if (event.target.closest('[data-fake-overlay]')) return;
        this._trigger('click', { latLng: this._latLngAt(event.clientX, event.clientY), domEvent: event });
      });
      this.setOptions(options);
      new ResizeObserver(() => this._draw()).observe(element);
      setTimeout(() => this._trigger('idle'), 0);
    }
    _size() {
      const box = this.element.getBoundingClientRect();
      return { box, width: box.width, height: box.height };
    }
    _latLngAt(clientX, clientY) {
      const { box } = this._size();
      // Whole pixels from the centre, as a map reads a tap.
      const dx = Math.trunc(clientX - (box.left + box.width / 2));
      const dy = Math.trunc(clientY - (box.top + box.height / 2));
      const x = worldX(this.center.lng(), this.zoom) + dx;
      const y = worldY(this.center.lat(), this.zoom) + dy;
      return new LatLng(latAt(y, this.zoom), lngAt(x, this.zoom));
    }
    _pixelOf(value) {
      const p = point(value);
      const { width, height } = this._size();
      return {
        x: width / 2 + worldX(p.lng(), this.zoom) - worldX(this.center.lng(), this.zoom),
        y: height / 2 + worldY(p.lat(), this.zoom) - worldY(this.center.lat(), this.zoom),
      };
    }
    _draw() {
      for (const overlay of this.overlays) overlay._draw();
    }
    _changed() {
      this._draw();
      setTimeout(() => this._trigger('idle'), 0);
    }
    setOptions(options) {
      if (options.gestureHandling) this.element.setAttribute('data-gesture-handling', options.gestureHandling);
      if (options.mapId) this.element.setAttribute('data-map-id', options.mapId);
    }
    getZoom() {
      return this.zoom;
    }
    setZoom(zoom) {
      const next = Math.max(0, Math.min(21, Math.round(zoom)));
      if (next === this.zoom) return;
      this.zoom = next;
      this._trigger('zoom_changed');
      this._changed();
    }
    getCenter() {
      return this.center;
    }
    setCenter(value) {
      this.center = point(value);
      this._trigger('center_changed');
      this._changed();
    }
    panTo(value) {
      this.setCenter(value);
    }
    getBounds() {
      const { width, height } = this._size();
      const cx = worldX(this.center.lng(), this.zoom);
      const cy = worldY(this.center.lat(), this.zoom);
      return new LatLngBounds(
        { lat: latAt(cy + height / 2, this.zoom), lng: lngAt(cx - width / 2, this.zoom) },
        { lat: latAt(cy - height / 2, this.zoom), lng: lngAt(cx + width / 2, this.zoom) },
      );
    }
    fitBounds(bounds, padding = 0) {
      const { width, height } = this._size();
      const room = (size) => Math.max(1, size - 2 * padding);
      let zoom = 21;
      while (zoom > 0) {
        const spanX = worldX(bounds.ne.lng(), zoom) - worldX(bounds.sw.lng(), zoom);
        const spanY = worldY(bounds.sw.lat(), zoom) - worldY(bounds.ne.lat(), zoom);
        if (spanX <= room(width) && spanY <= room(height)) break;
        zoom -= 1;
      }
      this.center = bounds.getCenter();
      if (zoom !== this.zoom) {
        this.zoom = zoom;
        this._trigger('zoom_changed');
      }
      this._changed();
    }
  }

  class Circle extends Events {
    constructor(options = {}) {
      super();
      this.element = document.createElement('div');
      this.element.setAttribute('data-fake-circle', '');
      Object.assign(this.element.style, { position: 'absolute', borderRadius: '50%', pointerEvents: 'none', boxSizing: 'border-box' });
      this.handle = document.createElement('div');
      this.handle.setAttribute('data-fake-overlay', '');
      this.handle.setAttribute('data-circle-handle', '');
      this.handle.setAttribute('aria-label', 'Delivery area edge');
      Object.assign(this.handle.style, {
        position: 'absolute',
        width: '14px',
        height: '14px',
        borderRadius: '50%',
        background: '#fff',
        border: '2px solid #065F46',
        transform: 'translate(-50%, -50%)',
        touchAction: 'none',
        zIndex: '4',
      });
      this.handle.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        this.handle.setPointerCapture(event.pointerId);
        const move = (moved) => {
          const centre = this.map._pixelOf(this.center);
          const box = this.map.element.getBoundingClientRect();
          const px = Math.abs(moved.clientX - box.left - centre.x);
          this.setRadius(Math.max(1, px * this._metresPerPixel()));
        };
        const up = () => {
          this.handle.removeEventListener('pointermove', move);
          this.handle.removeEventListener('pointerup', up);
        };
        this.handle.addEventListener('pointermove', move);
        this.handle.addEventListener('pointerup', up);
      });
      this.center = new LatLng(0, 0);
      this.radius = 0;
      this.map = null;
      this.setOptions(options);
    }
    _metresPerPixel() {
      return (156543.03392 * Math.cos(toRadians(this.center.lat()))) / 2 ** this.map.zoom;
    }
    setOptions(options) {
      if (options.strokeColor) this.element.style.border = `${options.strokeWeight ?? 2}px solid ${options.strokeColor}`;
      if (options.fillColor) this.element.style.background = `${options.fillColor}14`;
      if ('editable' in options) this.editable = Boolean(options.editable);
      if (options.center) this.setCenter(options.center);
      if (options.radius !== undefined) this.setRadius(options.radius);
      if ('map' in options) this.setMap(options.map);
    }
    setMap(map) {
      // The same map again (as Google does): nothing moves in the page, so a drag goes on.
      if (map && map === this.map) {
        this._draw();
        return;
      }
      if (this.map) this.map.overlays.delete(this);
      this.element.remove();
      this.handle.remove();
      this.map = map;
      if (map) {
        map.surface.appendChild(this.element);
        if (this.editable) map.surface.appendChild(this.handle);
        map.overlays.add(this);
        this._draw();
      }
    }
    getMap() {
      return this.map;
    }
    getCenter() {
      return this.center;
    }
    setCenter(value) {
      this.center = point(value);
      this._trigger('center_changed');
      this._draw();
    }
    getRadius() {
      return this.radius;
    }
    setRadius(radius) {
      this.radius = Number(radius);
      this._trigger('radius_changed');
      this._draw();
    }
    getBounds() {
      const dLat = this.radius / 111_320;
      const dLng = this.radius / (111_320 * Math.cos(toRadians(this.center.lat())));
      return new LatLngBounds(
        { lat: this.center.lat() - dLat, lng: this.center.lng() - dLng },
        { lat: this.center.lat() + dLat, lng: this.center.lng() + dLng },
      );
    }
    _draw() {
      if (!this.map) return;
      const { x, y } = this.map._pixelOf(this.center);
      const r = this.radius / this._metresPerPixel();
      Object.assign(this.element.style, { left: `${x - r}px`, top: `${y - r}px`, width: `${2 * r}px`, height: `${2 * r}px` });
      Object.assign(this.handle.style, { left: `${x + r}px`, top: `${y}px` });
    }
  }

  class AdvancedMarkerElement extends HTMLElement {
    constructor(options = {}) {
      super();
      this.setAttribute('data-fake-overlay', '');
      Object.assign(this.style, { position: 'absolute', transform: 'translate(-50%, -100%)', zIndex: '3', touchAction: 'none' });
      this._map = null;
      this._position = null;
      this.gmpDraggable = Boolean(options.gmpDraggable);
      if (options.title) {
        this.title = options.title;
        this.setAttribute('aria-label', options.title);
      }
      if (this.gmpDraggable) {
        this.setAttribute('role', 'button');
        this.tabIndex = 0;
      } else if (!options.gmpClickable) {
        // Neither draggable nor clickable: taps on it reach the map, as on Google's.
        this.style.pointerEvents = 'none';
      }
      if (options.content) this.appendChild(options.content);
      else this.textContent = '📍';
      this.addEventListener('pointerdown', (event) => this._dragFrom(event));
      this.addEventListener('click', (event) => event.stopPropagation());
      if (options.position) this.position = options.position;
      if (options.map) this.map = options.map;
    }
    get position() {
      return this._position ? this._position.toJSON() : null;
    }
    set position(value) {
      alive();
      this._position = value ? point(value) : null;
      this._draw();
    }
    get map() {
      return this._map;
    }
    set map(map) {
      alive();
      if (this._map) this._map.overlays.delete(this);
      this.remove();
      this._map = map || null;
      if (this._map) {
        this._map.surface.appendChild(this);
        this._map.overlays.add(this);
        this._draw();
      }
    }
    _draw() {
      if (!this._map || !this._position) return;
      const { x, y } = this._map._pixelOf(this._position);
      this.style.left = `${x}px`;
      this.style.top = `${y}px`;
    }
    _dragFrom(event) {
      if (!this.gmpDraggable || !this._map) return;
      event.stopPropagation();
      event.preventDefault();
      this.setPointerCapture(event.pointerId);
      const start = { x: event.clientX, y: event.clientY, at: this._map._pixelOf(this._position) };
      let moved = false;
      const move = (next) => {
        moved = true;
        this.style.left = `${start.at.x + next.clientX - start.x}px`;
        this.style.top = `${start.at.y + next.clientY - start.y}px`;
      };
      const up = (last) => {
        this.removeEventListener('pointermove', move);
        this.removeEventListener('pointerup', up);
        if (!moved) return;
        const box = this._map.element.getBoundingClientRect();
        const x = box.left + start.at.x + last.clientX - start.x;
        const y = box.top + start.at.y + last.clientY - start.y;
        this._position = this._map._latLngAt(x, y);
        this._draw();
        this.dispatchEvent(new Event('gmp-dragend'));
      };
      this.addEventListener('pointermove', move);
      this.addEventListener('pointerup', up);
    }
  }
  if (!customElements.get('fake-gmp-advanced-marker')) customElements.define('fake-gmp-advanced-marker', AdvancedMarkerElement);

  const libraries = {
    core: { LatLng, LatLngBounds },
    maps: { Map: FakeMap, Circle, LatLng, LatLngBounds },
    marker: { AdvancedMarkerElement },
  };
  maps.LatLng = LatLng;
  maps.LatLngBounds = LatLngBounds;
  maps.importLibrary = async (name) => {
    if (!libraries[name]) throw new Error(`fake Google Maps has no library ${name}`);
    return libraries[name];
  };
  window.__fakeGoogleMaps = { libraries };

  const callback = source.searchParams.get('callback');
  const resolve = callback ? callback.split('.').reduce((value, key) => value?.[key], window) : null;
  if (typeof resolve === 'function') resolve();
  if (window.__fakeGoogleMapsAuthFailure) {
    setTimeout(() => {
      keyRefused = true;
      window.gm_authFailure?.();
    }, 50);
  }
})();
