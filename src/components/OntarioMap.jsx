import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import mapStyle from '../lib/mapStyle.js';
import { groupPoints } from '../lib/groupPoints.js';
import { setWorkerUrl } from 'maplibre-gl';
// Vite doesn't find MapLibre's worker file on its own.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(workerUrl);

const DEFAULT_CENTER = [43.5, -80.4];
const DEFAULT_ZOOM = 10;

// Leaflet's camera moves are JavaScript, so the CSS reduced-motion rule doesn't reach them.
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// Short hops are quick, long jumps get time to be followed: 0.4s plus distance and zoom change, capped at 1.1s.
function flySeconds(map, to, zoom) {
  const screens = map.latLngToContainerPoint(to).distanceTo(map.getSize().divideBy(2)) / map.getSize().x;
  return Math.min(1.1, 0.4 + 0.3 * screens + 0.1 * Math.abs(zoom - map.getZoom()));
}

// One element per pin for its whole life; data-state on it drives the CSS (see index.css),
// so it can grow and shrink smoothly. The 40px box keeps the tap target large.
const pinIcon = L.divIcon({
  className: 'bk-pin',
  html: '<div style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;cursor:pointer"><span class="bk-dot"></span></div>',
  iconSize: [40, 40],
  iconAnchor: [20, 20],
});

const userIcon = L.divIcon({
  className: 'bk-pin',
  html: '<div class="bk-you"><span></span><small>You</small></div>',
  iconSize: [0, 0],
});

// Leaflet gives markers button focus but no button keys.
const onKeys = (marker, run) =>
  marker.getElement().addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    run();
  });

// Stands in for pins that would overlap on a phone-sized map.
const groupIcon = (n) =>
  L.divIcon({ className: 'bk-pin', html: `<span class="bk-group">${n}</span>`, iconSize: [44, 44], iconAnchor: [22, 22] });

// Focus ring is inset: the zoom group clips anything drawn outside it.
const iconBtn =
  'w-11 h-11 bg-white flex items-center justify-center text-ink cursor-pointer transition-colors hover:bg-soft active:bg-brand-soft focus-visible:-outline-offset-4';

const Icon = ({ children }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    {children}
  </svg>
);

// Leaflet map of markets with dot pins. `markets` items need { id, lat, lng }.
// `renderPopup(market)` returns the card shown next to the selected pin.
// `controls={false}` hides the zoom buttons (map used as a backdrop).
// `padLeft` is the width covered by a panel floating over the map's left side.
export default function OntarioMap({ markets, selectedMarketId, hoveredMarketId, onSelectMarket, userLocation, renderPopup, padLeft = 0, controls = true }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const groupLayerRef = useRef(null);
  const openerRef = useRef(null); // list row that opened the card from the keyboard
  const [focusCard, setFocusCard] = useState(false);
  const markersRef = useRef(new Map());
  const [popupPos, setPopupPos] = useState(null);
  const popupRef = useRef(null);
  const hasFitRef = useRef(false);
  const lastPickRef = useRef(undefined);
  const [flying, setFlying] = useState(false); // the card stays hidden while the camera flies
  // Latest selection/callback, read by Leaflet handlers bound once.
  const selectedRef = useRef(selectedMarketId);
  const onSelectRef = useRef(onSelectMarket);
  selectedRef.current = selectedMarketId;
  onSelectRef.current = onSelectMarket;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, zoomControl: false, maxZoom: 18 });
    // Check first: if MapLibre fails while being added, the half-added layer crashes the page.
    if (document.createElement('canvas').getContext('webgl2')) {
      maplibreGL({
        style: mapStyle,
        updateInterval: 0, // the default 32ms redraws the map at half the pins' frame rate
        attributionControl: { customAttribution: 'OpenFreeMap © OpenMapTiles © OpenStreetMap contributors' },
      }).addTo(map);
    } else {
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors' }).addTo(map);
    }
    map.attributionControl.setPrefix(false);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    groupLayerRef.current = L.layerGroup().addTo(map);
    map.on('zoomend resize', () => regroupRef.current());
    // Fires when a flight lands, or when the user takes over by dragging or zooming.
    map.on('moveend', () => setFlying(false));
    // Clicking empty map closes the popup (pin clicks don't reach here).
    map.on('click', () => onSelectRef.current && onSelectRef.current(null));
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // On narrow maps, swap pins closer than 28px for one numbered pin that zooms in when tapped.
  const regroup = () => {
    const map = mapRef.current;
    const groups = groupLayerRef.current;
    if (!map || !groups) return;
    groups.clearLayers();
    const pins = [...markersRef.current];
    pins.forEach(([, marker]) => (marker.getElement().style.display = ''));
    if (map.getSize().x >= 480) return;
    const points = pins
      .filter(([id]) => id !== selectedRef.current)
      .map(([, marker]) => ({ ...map.latLngToLayerPoint(marker.getLatLng()), marker }));
    groupPoints(points, 28).forEach((group) => {
      if (group.length < 2) return;
      group.forEach(({ marker }) => (marker.getElement().style.display = 'none'));
      const bounds = L.latLngBounds(group.map(({ marker }) => marker.getLatLng()));
      const zoomIn = () => map.fitBounds(bounds, { padding: [60, 60], maxZoom: 14, animate: !calm() });
      const groupPin = L.marker(bounds.getCenter(), { icon: groupIcon(group.length), title: `${group.length} markets, zoom in` })
        .on('click', zoomIn)
        .addTo(groups);
      onKeys(groupPin, zoomIn);
    });
  };
  const regroupRef = useRef(regroup);
  regroupRef.current = regroup;

  // Redraw pins and fit them in view.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    markersRef.current.clear();

    const points = [];
    markets.forEach((m) => {
      if (!m.lat || !m.lng) return;
      const marker = L.marker([m.lat, m.lng], { icon: pinIcon, title: m.name });
      // Clicking the open pin again closes it.
      const toggle = () => onSelectRef.current && onSelectRef.current(selectedRef.current === m.id ? null : m.id);
      marker.on('click', toggle);
      marker.addTo(layer);
      onKeys(marker, () => {
        openerRef.current = marker.getElement();
        setFocusCard(selectedRef.current !== m.id);
        toggle();
      });
      // Set before first paint, so a rebuilt pin doesn't replay its growth.
      marker.getElement().dataset.state = m.id === selectedMarketId ? 'selected' : 'normal';
      markersRef.current.set(m.id, marker);
      points.push([m.lat, m.lng]);
    });
    if (userLocation) {
      L.marker([userLocation.lat, userLocation.lng], { icon: userIcon, interactive: false, keyboard: false, zIndexOffset: -1000 }).addTo(layer);
      points.push([userLocation.lat, userLocation.lng]);
    }

    map.invalidateSize();
    if (points.length > 0) {
      // The first view appears in place; later changes (filters, location) glide.
      const pad = map.getSize().x < 480 ? 36 : 90; // phones can't spare 90px a side
      const options = { paddingTopLeft: [pad + padLeft, pad], paddingBottomRight: [pad, pad], maxZoom: 13 };
      if (hasFitRef.current && !calm()) {
        setFlying(true);
        const bounds = L.latLngBounds(points);
        const zoom = Math.min(options.maxZoom, map.getBoundsZoom(bounds, false, L.point(pad * 2 + padLeft, pad * 2)));
        map.flyToBounds(bounds, { ...options, duration: flySeconds(map, bounds.getCenter(), zoom) });
      } else map.fitBounds(L.latLngBounds(points), { ...options, animate: false });
      if (markets.length > 0) hasFitRef.current = true; // the shopper's dot alone isn't the first view
    }
    regroupRef.current();
    // Pins are rebuilt only when the list or location changes; selection is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets, userLocation, onSelectMarket, padLeft]);

  // Restyle pins on selection.
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const m = markets.find((x) => x.id === id);
      if (!m) return;
      const state = id === selectedMarketId ? 'selected' : id === hoveredMarketId ? 'hover' : 'normal';
      marker.getElement().dataset.state = state;
      marker.setZIndexOffset(state === 'selected' ? 1000 : state === 'hover' ? 500 : 0);
    });
    regroupRef.current();
  }, [selectedMarketId, hoveredMarketId, markets]);

  // Glide to the picked market (not on the single-market page, where nothing can be picked).
  // Layout effect: the card must be hidden before the first frame of the new pick is painted.
  useLayoutEffect(() => {
    const map = mapRef.current;
    const last = lastPickRef.current;
    lastPickRef.current = selectedMarketId;
    const m = markets.find((x) => x.id === selectedMarketId);
    if (!map || !onSelectRef.current || !m?.lat || !m?.lng || last === selectedMarketId) return;
    // With a known location the page auto-picks the nearest market (on load, or when a filter
    // hides the current pick); keep the overview then.
    if (userLocation && last !== null && !markets.some((x) => x.id === last)) return;
    const zoom = Math.max(map.getZoom(), 11);
    if (calm()) map.setView([m.lat, m.lng], zoom, { animate: false });
    else {
      setFlying(true);
      map.flyTo([m.lat, m.lng], zoom, { duration: flySeconds(map, [m.lat, m.lng], zoom) });
    }
  }, [selectedMarketId, markets, userLocation]);

  // Keep the React popup card next to the selected pin as the map moves.
  const updatePopup = useCallback(() => {
    const map = mapRef.current;
    const m = markets.find((x) => x.id === selectedMarketId);
    if (!map || !m) return setPopupPos(null);
    if (flying) return; // hidden in flight; placed once it lands
    const size = map.getSize();
    // Narrow map (phones): show the card as a sheet along the bottom instead of beside the pin.
    if (size.x < 480) return setPopupPos({ sheet: true });

    const p = map.latLngToContainerPoint([m.lat, m.lng]);
    const w = popupRef.current?.offsetWidth || 300;
    const h = popupRef.current?.offsetHeight || 200;
    const EDGE = 12;
    const RIGHT_CONTROLS = 72; // keep clear of the zoom buttons
    // Prefer the right of the pin; flip to the left when it wouldn't fit, then keep it inside the map.
    let left = p.x + 28;
    if (left + w > size.x - RIGHT_CONTROLS) left = p.x - 28 - w;
    left = Math.min(Math.max(padLeft + EDGE, left), Math.max(EDGE, size.x - w - RIGHT_CONTROLS));
    const top = Math.min(Math.max(EDGE, p.y - 24), Math.max(EDGE, size.y - h - EDGE));
    setPopupPos({ left, top });
  }, [markets, selectedMarketId, flying, padLeft]);

  // Re-place once the card has rendered and its real size is known.
  useEffect(() => {
    const id = requestAnimationFrame(updatePopup);
    return () => cancelAnimationFrame(id);
  }, [updatePopup, selectedMarketId]);

  // Also re-place whenever the card itself changes size (e.g. switching from the phone strip back to beside the pin).
  const updatePopupRef = useRef(updatePopup);
  updatePopupRef.current = updatePopup;
  const popupObserver = useRef(null);
  const setPopupEl = useCallback((el) => {
    popupObserver.current?.disconnect();
    popupRef.current = el;
    if (el && typeof ResizeObserver !== 'undefined') {
      popupObserver.current = new ResizeObserver(() => updatePopupRef.current());
      popupObserver.current.observe(el);
    }
  }, []);

  // Re-measure the map whenever its box changes size (window resize, list/map stacking on phones),
  // otherwise Leaflet keeps its old size and leaves blank areas.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => mapRef.current?.invalidateSize({ pan: false }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Layout effect: on landing, the card must be in place before it is painted.
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    updatePopup();
    map.on('move zoom resize', updatePopup);
    return () => map.off('move zoom resize', updatePopup);
  }, [updatePopup]);

  // Escape closes the popup, handing focus back to the list row if it was in the card.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || selectedRef.current == null) return;
      const inCard = popupRef.current?.contains(document.activeElement);
      onSelectRef.current && onSelectRef.current(null);
      if (inCard) openerRef.current?.focus();
    };
    // A click with detail 0 came from Enter or Space: take that keyboard user to the card.
    const onClick = (e) => {
      const row = e.detail === 0 && e.target.closest?.('[aria-current]');
      if (!row) return;
      openerRef.current = row;
      setFocusCard(true);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, []);

  // Focus once the card is on screen (it is hidden during the flight).
  useEffect(() => {
    if (!focusCard || flying || !popupPos) return;
    const id = requestAnimationFrame(() => {
      const card = popupRef.current;
      if (!card || getComputedStyle(card).visibility === 'hidden') return;
      card.querySelector('a, button')?.focus({ preventScroll: true });
      setFocusCard(false);
    });
    return () => cancelAnimationFrame(id);
  }, [focusCard, flying, popupPos]);

  const selected = markets.find((x) => x.id === selectedMarketId);

  return (
    <div className="relative w-full h-full bg-map overflow-hidden">
      <div ref={containerRef} className="absolute inset-0" />

      {selected && popupPos && renderPopup && (
        // The outer box follows the pin; the inner one pops in. Both use transform, so they need separate elements.
        <div
          key={selected.id}
          ref={setPopupEl}
          className={`absolute z-[500] ${popupPos.sheet ? 'left-3 right-3 bottom-3 [&>*>*]:w-full [&>*>*]:box-border' : 'left-0 top-0'} ${flying ? 'invisible' : ''}`}
          style={popupPos.sheet ? undefined : { transform: `translate3d(${popupPos.left}px, ${popupPos.top}px, 0)` }}
        >
          <div className={flying ? '' : 'animate-pop'}>{renderPopup(selected)}</div>
        </div>
      )}

      <div hidden={!controls} className="absolute right-5 top-5 z-[500] flex flex-col [&[hidden]]:hidden rounded-lg overflow-hidden bg-white shadow-soft">
        <button type="button" aria-label="Zoom in" className={iconBtn} onClick={() => mapRef.current?.zoomIn()}><Icon><path d="M12 5v14M5 12h14" /></Icon></button>
        <button type="button" aria-label="Zoom out" className={iconBtn} onClick={() => mapRef.current?.zoomOut()}><Icon><path d="M5 12h14" /></Icon></button>
      </div>
      {userLocation && (
        <button
          type="button"
          aria-label="Centre on my location"
          onClick={() => {
            const map = mapRef.current;
            const to = [userLocation.lat, userLocation.lng];
            if (calm()) return map.setView(to, 12, { animate: false });
            setFlying(true);
            map.flyTo(to, 12, { duration: flySeconds(map, to, 12) });
          }}
          className={`${iconBtn} absolute right-5 top-[122px] z-[500] rounded-lg shadow-soft`}
        >
          <Icon>
            <circle cx="12" cy="12" r="6" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
          </Icon>
        </button>
      )}
    </div>
  );
}
