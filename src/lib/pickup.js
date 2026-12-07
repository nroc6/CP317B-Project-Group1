/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Pickup days from a market's hours table. Shared by the browser and the server
// (server/models/Order.ts imports this), so checkout only offers dates the server accepts.

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_WORD = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)s?';
export const PICKUP_HORIZON_DAYS = 21;

// "St. Jacobs Farmers' Market" -> "St. Jacobs"
export const shortMarketName = (name) => String(name || '').replace(/\s+Farmers'?\s+Market$/i, '').trim();

// Weekday numbers named in an hours-table label: "Monday – Saturday", "Outdoor Market (Thu & Sat)".
export function weekdaysIn(text) {
  const found = new Set();
  const rest = String(text || '')
    .toLowerCase()
    .replace(new RegExp(`\\b(${DAY_WORD})\\s*(?:–|-|to)\\s*(${DAY_WORD})\\b`, 'g'), (_, a, b) => {
      const end = WEEKDAYS.indexOf(b.slice(0, 3));
      for (let d = WEEKDAYS.indexOf(a.slice(0, 3)); ; d = (d + 1) % 7) {
        found.add(d);
        if (d === end) break;
      }
      return ' ';
    });
  for (const m of rest.matchAll(new RegExp(`\\b${DAY_WORD}\\b`, 'g'))) found.add(WEEKDAYS.indexOf(m[0].slice(0, 3)));
  return found;
}

// shortcut: a row is summer-only when its text says "summer" or "Labour Day" (mid-June to Labour Day);
// give hours rows real start/end dates when a market needs any other season.
function inSeason(row, date) {
  if (!/summer|labou?r day/i.test(`${row.day} ${row.hours}`)) return true;
  const year = date.getUTCFullYear();
  const labourDay = 1 + ((8 - new Date(Date.UTC(year, 8, 1)).getUTCDay()) % 7);
  return date >= Date.UTC(year, 5, 15) && date <= Date.UTC(year, 8, labourDay);
}

// Rows of an hours table when vendors are there. Where a table names its farmers' market
// apart from food hall or indoor days, vendors are only there then.
function vendorRows(hoursTable) {
  const open = (hoursTable || []).filter((r) => r && r.hours && !/closed/i.test(r.hours));
  const farmers = open.filter((r) => /farmers/i.test(r.day));
  return farmers.length ? farmers : open;
}

// Same rows, leaving out summer-only ones when it isn't summer.
export function currentRows(hoursTable, now = new Date()) {
  const today = new Date(ontarioToday(now));
  return vendorRows(hoursTable).filter((r) => inSeason(r, today));
}

// Today's date in Ontario, as UTC midnight, so browser and server agree whatever their own time zone is.
function ontarioToday(now) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return Date.UTC(get('year'), get('month') - 1, get('day'));
}

// Every open market day in the next three weeks (starting tomorrow): [{ label, hours }].
export function pickupDays(hoursTable, marketName, now = new Date()) {
  const rows = vendorRows(hoursTable);
  const today = ontarioToday(now);
  const out = [];
  for (let i = 1; i <= PICKUP_HORIZON_DAYS; i++) {
    const date = new Date(today + i * 86400000);
    const open = rows.filter((r) => weekdaysIn(r.day).has(date.getUTCDay()) && inSeason(r, date));
    if (open.length === 0) continue;
    const hours = open.map((r) => {
      const time = String(r.hours).replace(/\s*\(.*?\)/g, '');
      return open.length > 1 ? `${r.day}: ${time}` : time;
    });
    out.push({
      label: `${shortMarketName(marketName)} — ${DAY_NAMES[date.getUTCDay()]}, ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`,
      hours: hours.join('; '),
    });
  }
  return out;
}
