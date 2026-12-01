/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';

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

const DAY_ABBR = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
};

const abbr = (day) => DAY_ABBR[String(day || '').toLowerCase()] || String(day || '').slice(0, 3);

// Rows of a market's hours table that are actually open.
function openRows(market) {
  return (market?.hoursTable || []).filter((r) => r && r.hours && !/closed/i.test(r.hours));
}

// "Thu & Sat" style summary of market days.
export function marketDays(market) {
  const days = openRows(market).map((r) => abbr(r.day));
  if (days.length === 0) return market?.summaryHours || '';
  if (days.length <= 2) return days.join(' & ');
  return `${days.slice(0, -1).join(', ')} & ${days[days.length - 1]}`;
}

// "7:00 AM – 3:30 PM" -> "7–3:30"
function compactHours(hours) {
  return String(hours)
    .replace(/:00/g, '')
    .replace(/\s*(AM|PM)\s*/gi, '')
    .replace(/\s*[–-]\s*/g, '–')
    .trim();
}

// "Thu 7–3:30 · Sat 7–3:30" style line for map popups.
export function marketHoursLine(market) {
  const rows = openRows(market);
  if (rows.length === 0) return market?.summaryHours || '';
  return rows.map((r) => `${abbr(r.day)} ${compactHours(r.hours)}`).join(' · ');
}

// Pills for the market page: "Thu 7 am – 3:30 pm".
export function marketHourPills(market) {
  return openRows(market).map((r) => ({
    key: r.day,
    label: `${abbr(r.day)} ${String(r.hours).replace(/:00/g, '').replace(/\s*(AM|PM)/g, (m) => ' ' + m.trim().toLowerCase())}`,
  }));
}

const WEEKDAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

// "St. Jacobs Farmers' Market" -> "St. Jacobs"
export const shortMarketName = (name) => String(name || '').replace(/\s+Farmers'?\s+Market$/i, '').trim();

// Next few market days (starting tomorrow) from an hours table, as labels like "St. Jacobs — Sat, Nov 28".
export function upcomingPickupDays(hoursTable, marketName, count = 3, from = new Date()) {
  const openDays = (hoursTable || [])
    .filter((r) => r && r.hours && !/closed/i.test(r.hours))
    .map((r) => WEEKDAY_INDEX[String(r.day).slice(0, 3).toLowerCase()])
    .filter((d) => d !== undefined);
  const label = shortMarketName(marketName);
  if (openDays.length === 0) return [`${label} — next market day`];

  const out = [];
  const day = new Date(from);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + 1);
  for (let i = 0; i < 21 && out.length < count; i++) {
    if (openDays.includes(day.getDay())) {
      out.push(`${label} — ${day.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric' })}`);
    }
    day.setDate(day.getDate() + 1);
  }
  return out;
}
