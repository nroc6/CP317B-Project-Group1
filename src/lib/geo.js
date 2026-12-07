/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { currentRows, weekdaysIn } from './pickup.js';

// Great-circle distance between two lat/lng points, in km.
export function distanceKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export const formatKm = (km) => (km == null ? '' : `${km < 10 ? km.toFixed(1) : Math.round(km)} km`);

// Location is kept in memory for this tab only — never saved.
let cachedLocation = null;

// Asks the browser for the user's position once; returns { location, status }.
// status: 'pending' | 'granted' | 'denied' | 'unsupported'
export function useUserLocation() {
  const [location, setLocation] = useState(cachedLocation);
  const [status, setStatus] = useState(cachedLocation ? 'granted' : 'pending');

  useEffect(() => {
    if (cachedLocation) return;
    if (!navigator.geolocation) {
      setStatus('unsupported');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        cachedLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setLocation(cachedLocation);
        setStatus('granted');
      },
      () => setStatus('denied'),
      { timeout: 8000, maximumAge: 600000 }
    );
  }, []);

  return { location, status };
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Day numbers (0 = Sunday) as text: "Daily", "Wed–Sat", "Thu & Sat".
function dayLabel(days) {
  const order = [...days].map((d) => (d + 6) % 7).sort((a, b) => a - b);
  if (order.length === 7) return 'Daily';
  const names = order.map((d) => DAY_NAMES[d]);
  const inARow = order[order.length - 1] - order[0] === order.length - 1;
  if (order.length > 2 && inARow) return `${names[0]}–${names[names.length - 1]}`;
  return names.length > 2 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}` : names.join(' & ');
}

// Weekdays (0 = Sunday) when vendors are at the market at this time of year.
function openDays(market) {
  return new Set(currentRows(market?.hoursTable).flatMap((r) => [...weekdaysIn(r.day)]));
}

export const isOpenSaturday = (market) => openDays(market).has(6);

// "Thu & Sat" style summary of market days.
export function marketDays(market) {
  return dayLabel(openDays(market)) || market?.summaryHours || '';
}

// "7:00 AM – 3:30 PM" -> "7–3:30"
function compactHours(hours) {
  return String(hours)
    .replace(/\s*\(.*?\)/g, '')
    .replace(/:00/g, '')
    .replace(/\s*(AM|PM)\s*/gi, '')
    .replace(/\s*[–-]\s*/g, '–')
    .trim();
}

// "Thu 7–3:30 · Sat 7–3:30" style line for map popups.
export function marketHoursLine(market) {
  const rows = currentRows(market?.hoursTable);
  return rows.map((r) => `${dayLabel(weekdaysIn(r.day))} ${compactHours(r.hours)}`).join(' · ') || market?.summaryHours || '';
}
