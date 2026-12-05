// Self-check: node src/lib/pickup.test.mjs
import assert from 'node:assert/strict';
import { pickupDays } from './pickup.js';

const dec5 = new Date('2026-12-05T17:00:00Z'); // a Saturday
const row = (day, hours = '8:00 AM – 3:00 PM') => ({ day, hours });
const next = (table, now = dec5) => pickupDays(table, 'X', now).slice(0, 3).map((d) => d.label.split(', ')[1]);

// Summer-only Tuesday is not offered in December.
assert.deepEqual(next([row('Thursday'), row('Saturday'), row('Tuesday (Summer)', '8:00 AM – 3:00 PM (Mid-June – Labor Day)')]), ['Dec 10', 'Dec 12', 'Dec 17']);
assert.deepEqual(next([row('Saturday'), row('Thursday Night Market (Summer)')]), ['Dec 12', 'Dec 19', 'Dec 26']);
// ...but is in July.
assert.deepEqual(next([row('Tuesday (Summer)')], new Date('2027-07-01T17:00:00Z')), ['Jul 6', 'Jul 13', 'Jul 20']);
// Ranges and bracketed lists.
assert.deepEqual(next([row('Monday – Wednesday'), row('Thursday – Saturday'), row('Sunday')]), ['Dec 6', 'Dec 7', 'Dec 8']);
assert.deepEqual(next([row('Monday – Saturday')]), ['Dec 7', 'Dec 8', 'Dec 9']);
assert.deepEqual(next([row('Outdoor Farmers Market (Thu & Sat)')]), ['Dec 10', 'Dec 12', 'Dec 17']);
assert.deepEqual(next([row('Tuesday – Friday')]), ['Dec 8', 'Dec 9', 'Dec 10']);
// A named farmers' market wins over food hall / indoor rows.
assert.deepEqual(next([row('Saturday Farmers Market'), row('Tuesday – Friday Food Hall')]), ['Dec 12', 'Dec 19', 'Dec 26']);
assert.deepEqual(next([row('Monday – Saturday'), row('Sunday'), row('Outdoor Farmers Market (Thu & Sat)', '8:00 AM – 1:00 PM')]), ['Dec 10', 'Dec 12', 'Dec 17']);
// Closed rows, year rollover, Ontario date late in the evening.
assert.deepEqual(next([row('Saturday', 'Closed')]), []);
assert.deepEqual(next([row('Saturday')], new Date('2026-12-27T12:00:00Z')), ['Jan 2', 'Jan 9', 'Jan 16']);
assert.equal(pickupDays([row('Sunday')], 'X', new Date('2026-12-06T03:00:00Z'))[0].label, 'X — Sun, Dec 6');
console.log('pickup ok');
