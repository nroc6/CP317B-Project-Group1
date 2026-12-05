/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const DEFAULT_CENTER = [43.5, -80.4];
const DEFAULT_ZOOM = 10;

// Plain dot pin with a white ring. Ink-black by default so it reads on green
// parkland and grey streets alike; bigger when hovered in the list; brand green,
// biggest and outlined in ink when selected. The 40px box keeps the tap target large.
function pinIcon(state) {
  const dot = state === 'selected' ? 26 : state === 'hover' ? 22 : 18;
  const fill = state === 'selected' ? '#17432A' : '#2C6B3F';
  const ring = state === 'selected'
    ? 'box-shadow:0 0 0 3px #B7DD9B,0 4px 10px rgba(23,67,42,.45);'
    : 'box-shadow:0 2px 6px rgba(28,27,23,.35);';
  return L.divIcon({
    className: 'bk-pin',
    html: `<div style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;cursor:pointer"><span style="width:${dot}px;height:${dot}px;box-sizing:border-box;border-radius:50%;background:${fill};border:3px solid #fff;${ring}"></span></div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

const userIcon = L.divIcon({
  className: 'bk-pin',
  html: `<div style="display:flex;flex-direction:column;align-items:center;gap:6px;transform:translate(-50%,-11px);width:max-content">
    <span style="width:16px;height:16px;border-radius:50%;background:#2D6CDF;border:3px solid #fff;box-shadow:0 0 0 8px rgba(45,108,223,.18)"></span>
    <span style="font:600 12px 'Inter Variable',Inter,sans-serif;color:#1C1B17;background:rgba(255,255,255,.85);padding:2px 6px;border-radius:4px">You</span></div>`,
  iconSize: [0, 0],
});

const iconBtn =
  'w-11 h-11 bg-white flex items-center justify-center text-xl text-ink cursor-pointer hover:bg-soft';

// Leaflet map of markets with dot pins. `markets` items need { id, lat, lng }.
// `renderPopup(market)` returns the card shown next to the selected pin.
export default function OntarioMap({ markets, selectedMarketId, hoveredMarketId, onSelectMarket, userLocation, renderPopup }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const markersRef = useRef(new Map());
  const [popupPos, setPopupPos] = useState(null);
  const popupRef = useRef(null);
  // Latest selection/callback, read by Leaflet handlers bound once.
  const selectedRef = useRef(selectedMarketId);
  const onSelectRef = useRef(onSelectMarket);
  selectedRef.current = selectedMarketId;
  onSelectRef.current = onSelectMarket;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, zoomControl: false });
    // Tile server is a setting (see .env.example): OpenStreetMap's free servers by default,
    // a paid/free-tier provider for the live site.
    L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: import.meta.env.VITE_MAP_TILE_ATTRIBUTION || '© OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);
    map.attributionControl.setPrefix(false);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    // Clicking empty map closes the popup (pin clicks don't reach here).
    map.on('click', () => onSelectRef.current && onSelectRef.current(null));
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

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
      const marker = L.marker([m.lat, m.lng], { icon: pinIcon(m.id === selectedMarketId ? 'selected' : 'normal'), title: m.name });
      // Clicking the open pin again closes it.
      marker.on('click', () => onSelectRef.current && onSelectRef.current(selectedRef.current === m.id ? null : m.id));
      marker.addTo(layer);
      markersRef.current.set(m.id, marker);
      points.push([m.lat, m.lng]);
    });
    if (userLocation) {
      L.marker([userLocation.lat, userLocation.lng], { icon: userIcon, interactive: false, keyboard: false }).addTo(layer);
      points.push([userLocation.lat, userLocation.lng]);
    }

    map.invalidateSize();
    if (points.length > 0) {
      map.fitBounds(L.latLngBounds(points), { padding: [90, 90], maxZoom: 13, animate: false });
    }
    // Pins are rebuilt only when the list or location changes; selection is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets, userLocation, onSelectMarket]);

  // Restyle pins on selection.
  useEffect(() => {
    markersRef.current.forEach((marker, id) => {
      const m = markets.find((x) => x.id === id);
      if (!m) return;
      const state = id === selectedMarketId ? 'selected' : id === hoveredMarketId ? 'hover' : 'normal';
      marker.setIcon(pinIcon(state));
      marker.setZIndexOffset(state === 'selected' ? 1000 : state === 'hover' ? 500 : 0);
    });
  }, [selectedMarketId, hoveredMarketId, markets]);

  // Keep the React popup card next to the selected pin as the map moves.
  const updatePopup = useCallback(() => {
    const map = mapRef.current;
    const m = markets.find((x) => x.id === selectedMarketId);
    if (!map || !m) return setPopupPos(null);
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
    left = Math.min(Math.max(EDGE, left), Math.max(EDGE, size.x - w - RIGHT_CONTROLS));
    const top = Math.min(Math.max(EDGE, p.y - 24), Math.max(EDGE, size.y - h - EDGE));
    setPopupPos({ left, top });
  }, [markets, selectedMarketId]);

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

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    updatePopup();
    map.on('move zoom resize', updatePopup);
    return () => map.off('move zoom resize', updatePopup);
  }, [updatePopup]);

  // Escape closes the popup.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && selectedRef.current != null) onSelectRef.current && onSelectRef.current(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const selected = markets.find((x) => x.id === selectedMarketId);

  return (
    <div className="relative w-full h-full bg-map overflow-hidden">
      <div ref={containerRef} className="absolute inset-0" />

      {selected && popupPos && renderPopup &&
        (popupPos.sheet ? (
          <div ref={setPopupEl} className="absolute z-[500] left-3 right-3 bottom-3 [&>*]:w-full [&>*]:box-border">
            {renderPopup(selected)}
          </div>
        ) : (
          <div ref={setPopupEl} className="absolute z-[500]" style={{ left: popupPos.left, top: popupPos.top }}>
            {renderPopup(selected)}
          </div>
        ))}

      <div className="absolute right-5 top-5 z-[500] flex flex-col rounded-[10px] overflow-hidden border border-line-2 bg-white">
        <button type="button" aria-label="Zoom in" className={`${iconBtn} border-b border-line`} onClick={() => mapRef.current?.zoomIn()}>+</button>
        <button type="button" aria-label="Zoom out" className={iconBtn} onClick={() => mapRef.current?.zoomOut()}>−</button>
      </div>
      {userLocation && (
        <button
          type="button"
          aria-label="Centre on my location"
          onClick={() => mapRef.current?.setView([userLocation.lat, userLocation.lng], 12)}
          className={`${iconBtn} absolute right-5 top-[122px] z-[500] rounded-[10px] border border-line-2`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#17432A" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="6" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
          </svg>
        </button>
      )}
    </div>
  );
}
