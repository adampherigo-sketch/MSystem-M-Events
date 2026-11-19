import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { eventFromSupabase, eventToSupabase } from '../../src/data/supabase-event-mapper.js';
import { fromStorageTimestamp, toStorageTimestamp } from '../../src/data/civil-time.js';
import { splitDateTimeValue } from '../../src/admin/event-form.js';

// The mapper must be immune to the machine timezone: re-run under extreme zones.
const EXTREME_ZONES = ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Los_Angeles', 'Asia/Kolkata', 'UTC'];

function runInZones() {
  for (const zone of EXTREME_ZONES) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, TZ: zone, M_EVENTS_TEST_TZ_CHILD: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8'
    });
    if (result.status !== 0) {
      throw new Error(`supabase-event-mapper tests failed under TZ=${zone}:\n${result.stdout}${result.stderr}`);
    }
  }
}

function supabaseRow(overrides = {}) {
  return {
    id: 'evt_1',
    tenant_id: 'pma-consulting',
    title: 'Strategy Workshop',
    description: '',
    start_at: '2026-09-10T19:00:00+00:00',
    end_at: '2026-09-10T20:30:00+00:00',
    all_day: false,
    location_name: '',
    location_address: '',
    category: 'Workshop',
    registration_url: '',
    attachment: null,
    status: 'published',
    created_at: '2026-08-01T00:00:00+00:00',
    updated_at: '2026-08-01T00:00:00+00:00',
    published_at: '2026-08-01T12:00:00+00:00',
    ...overrides
  };
}

function assertTimedRoundTrip() {
  // PostgREST-style timestamptz -> civil wall-clock the form/calendars expect.
  const event = eventFromSupabase(supabaseRow());
  assert.equal(event.start, '2026-09-10T19:00', `start civil in TZ=${process.env.TZ}`);
  assert.equal(event.end, '2026-09-10T20:30', `end civil in TZ=${process.env.TZ}`);

  // The form loads it at the intended local time (no browser-timezone shift).
  assert.deepEqual(splitDateTimeValue(event.start), { date: '2026-09-10', time: '19:00' });
  assert.deepEqual(splitDateTimeValue(event.end), { date: '2026-09-10', time: '20:30' });

  // Saving it straight back must produce the identical stored instant.
  const outbound = eventToSupabase(event);
  assert.equal(outbound.start_at, '2026-09-10T19:00:00Z');
  assert.equal(outbound.end_at, '2026-09-10T20:30:00Z');

  // published_at is a true instant and must pass through untouched.
  assert.equal(outbound.published_at, '2026-08-01T12:00:00+00:00');
}

function assertNoDriftOverManyEdits() {
  // Open -> save -> open -> save ... must never move the time.
  let row = supabaseRow();
  for (let i = 0; i < 5; i += 1) {
    const event = eventFromSupabase(row);
    assert.equal(event.start, '2026-09-10T19:00', `edit ${i} start`);
    assert.equal(event.end, '2026-09-10T20:30', `edit ${i} end`);
    const outbound = eventToSupabase(event);
    // Simulate Postgres re-rendering the stored value on the next read.
    row = supabaseRow({
      start_at: outbound.start_at.replace('Z', '+00:00'),
      end_at: outbound.end_at.replace('Z', '+00:00')
    });
  }
}

function assertChangingTheTime() {
  const event = eventFromSupabase(supabaseRow());
  // User changes 19:00 -> 16:45 in the form.
  event.start = '2026-09-10T16:45';
  const outbound = eventToSupabase(event);
  assert.equal(outbound.start_at, '2026-09-10T16:45:00Z');
  // And it reads back as exactly 16:45.
  const reopened = eventFromSupabase(supabaseRow({ start_at: '2026-09-10T16:45:00+00:00' }));
  assert.equal(reopened.start, '2026-09-10T16:45');
}

function assertAllDayUnchanged() {
  const event = eventFromSupabase(supabaseRow({
    all_day: true,
    start_at: '2026-09-18T00:00:00+00:00',
    end_at: '2026-09-20T00:00:00+00:00'
  }));
  assert.equal(event.start, '2026-09-18');
  assert.equal(event.end, '2026-09-20');
  assert.equal(event.allDay, true);

  const outbound = eventToSupabase(event);
  assert.equal(outbound.start_at, '2026-09-18');
  assert.equal(outbound.end_at, '2026-09-20');

  // A date-only value that was never sent through Postgres still works.
  assert.equal(toStorageTimestamp('2026-09-18'), '2026-09-18');
  assert.equal(fromStorageTimestamp('2026-09-18', { allDay: true }), '2026-09-18');
}

function assertDstDatesRoundTrip() {
  // US spring-forward (2:30am does not exist in America/* local time) and
  // fall-back (1:30am is ambiguous). Floating civil time has no such gaps:
  // the digits the user typed are always preserved.
  for (const civil of ['2026-03-08T02:30', '2026-11-01T01:30', '2027-03-14T02:15', '2026-10-25T02:30']) {
    const stored = toStorageTimestamp(civil);
    assert.equal(stored, `${civil}:00Z`);
    const back = fromStorageTimestamp(stored.replace('Z', '+00:00'), { allDay: false });
    assert.equal(back, civil, `DST-relevant civil ${civil} in TZ=${process.env.TZ}`);
  }
}

function assertToleratesOtherRenderings() {
  // PostgREST may include fractional seconds.
  assert.equal(fromStorageTimestamp('2026-09-10T19:00:00.123456+00:00', { allDay: false }), '2026-09-10T19:00');
  // Or render in a non-UTC session timezone (same instant we stored as 19:00Z).
  assert.equal(fromStorageTimestamp('2026-09-10T15:00:00-04:00', { allDay: false }), '2026-09-10T19:00');
  // Or hand back a naive value (no zone) — treat the digits as civil.
  assert.equal(fromStorageTimestamp('2026-09-10T19:00:00', { allDay: false }), '2026-09-10T19:00');
  // Empty stays empty.
  assert.equal(toStorageTimestamp(''), null);
  assert.equal(toStorageTimestamp(null), null);
  assert.equal(fromStorageTimestamp(null, {}), '');
}

assertTimedRoundTrip();
assertNoDriftOverManyEdits();
assertChangingTheTime();
assertAllDayUnchanged();
assertDstDatesRoundTrip();
assertToleratesOtherRenderings();

if (!process.env.M_EVENTS_TEST_TZ_CHILD) {
  runInZones();
  console.log('client supabase-event-mapper tests passed (all timezones)');
}
