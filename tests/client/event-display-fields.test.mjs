import assert from 'node:assert/strict';
import { normalizeEvent, normalizeSlug, validateEvent } from '../../src/core/event-model.js';
import { eventFromSupabase, eventToSupabase } from '../../src/data/supabase-event-mapper.js';
import { projectPublicEvents } from '../../src/data/public-event-source.js';

// Slug normalization
assert.equal(normalizeSlug('  Buddies Spa Halloween 2026 '), 'buddies-spa-halloween-2026');
assert.equal(normalizeSlug('--Farpoint__Convention--2027--'), 'farpoint-convention-2027');
assert.equal(normalizeSlug(''), '');
assert.equal(normalizeSlug(null), '');

// Defaults on a plain event
const plain = normalizeEvent({ title: 'Plain', start: '2026-12-01' });
assert.equal(plain.slug, '');
assert.equal(plain.role, '');
assert.equal(plain.lastEntry, '');
assert.deepEqual(plain.details, []);
assert.equal(plain.calendarPoster, false);
assert.equal(validateEvent(plain).valid, true);

// Details: arrays and newline strings, trimmed, blanks dropped, capped at 20
assert.deepEqual(normalizeEvent({ details: [' A ', '', 'B'] }).details, ['A', 'B']);
assert.deepEqual(normalizeEvent({ details: 'One\n\n Two \n' }).details, ['One', 'Two']);
assert.equal(normalizeEvent({ details: Array.from({ length: 30 }, (_, i) => `x${i}`) }).details.length, 20);

// Validation
assert.equal(validateEvent(normalizeEvent({ title: 'T', start: '2026-12-01', lastEntry: 'x'.repeat(41) })).valid, false);

// Supabase round trip
const row = {
  id: '11111111-1111-4111-8111-111111111111',
  tenant_id: 'pma-consulting',
  title: 'Buddies Spa Halloween',
  description: 'Costume party',
  start_at: '2026-10-24T19:00:00+00:00',
  end_at: '2026-10-24T22:00:00+00:00',
  all_day: false,
  location_name: 'Buddies Spa',
  location_address: null,
  category: 'Partner Event',
  registration_url: null,
  attachment: null,
  slug: 'buddies-spa-halloween-2026',
  role: 'Hosted by PMA Consulting LLC',
  last_entry: '9:40 PM',
  details: ['DJ set', '21+'],
  calendar_poster: true,
  status: 'published',
  created_at: '2026-11-20T00:00:00Z',
  updated_at: '2026-11-20T00:00:00Z',
  published_at: '2026-11-20T00:00:00Z'
};

const event = eventFromSupabase(row);
assert.equal(event.start, '2026-10-24T19:00');
assert.equal(event.slug, 'buddies-spa-halloween-2026');
assert.equal(event.role, 'Hosted by PMA Consulting LLC');
assert.equal(event.lastEntry, '9:40 PM');
assert.deepEqual(event.details, ['DJ set', '21+']);
assert.equal(event.calendarPoster, true);

const back = eventToSupabase(event);
assert.equal(back.slug, 'buddies-spa-halloween-2026');
assert.equal(back.role, 'Hosted by PMA Consulting LLC');
assert.equal(back.last_entry, '9:40 PM');
assert.deepEqual(back.details, ['DJ set', '21+']);
assert.equal(back.calendar_poster, true);
assert.equal(back.start_at, '2026-10-24T19:00:00Z');

// Empty extras go to null / [] / false, never undefined
const emptyBack = eventToSupabase(plain);
assert.equal(emptyBack.slug, null);
assert.equal(emptyBack.role, null);
assert.equal(emptyBack.last_entry, null);
assert.deepEqual(emptyBack.details, []);
assert.equal(emptyBack.calendar_poster, false);

// Rows from before the migration (no new columns) still map cleanly
const legacy = { ...row };
for (const key of ['slug', 'role', 'last_entry', 'details', 'calendar_poster']) delete legacy[key];
const legacyEvent = eventFromSupabase(legacy);
assert.equal(legacyEvent.slug, '');
assert.deepEqual(legacyEvent.details, []);
assert.equal(legacyEvent.calendarPoster, false);

// Public projection carries the display fields
const [publicEvent] = projectPublicEvents([event]);
assert.equal(publicEvent.slug, 'buddies-spa-halloween-2026');
assert.equal(publicEvent.role, 'Hosted by PMA Consulting LLC');
assert.equal(publicEvent.lastEntry, '9:40 PM');
assert.deepEqual(publicEvent.details, ['DJ set', '21+']);
assert.equal(publicEvent.calendarPoster, true);
assert.equal('tenantId' in publicEvent, false);

console.log('client event display field tests passed');
