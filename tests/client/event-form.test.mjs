import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { splitDateTimeValue } from '../../src/admin/event-form.js';
import { normalizeEvent } from '../../src/core/event-model.js';

// splitDateTimeValue must be timezone-independent for the naive local strings
// M-Events stores, so run the assertions again under extreme UTC offsets.
const EXTREME_ZONES = ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'Asia/Kathmandu', 'UTC'];

function runInZones() {
  for (const zone of EXTREME_ZONES) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, TZ: zone, M_EVENTS_TEST_TZ_CHILD: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8'
    });

    if (result.status !== 0) {
      throw new Error(`event-form tests failed under TZ=${zone}:\n${result.stdout}${result.stderr}`);
    }
  }
}

function assertDateTimeRoundTrips() {
  // Date-only (all-day / date-only) values pass straight through, no time.
  assert.deepEqual(splitDateTimeValue('2026-09-18'), { date: '2026-09-18', time: '' });
  assert.deepEqual(splitDateTimeValue('2026-01-01'), { date: '2026-01-01', time: '' });

  // Timed values keep their intended local date AND time regardless of timezone.
  for (const [value, expected] of [
    ['2026-09-10T15:00', { date: '2026-09-10', time: '15:00' }],
    ['2026-09-10T22:00', { date: '2026-09-10', time: '22:00' }], // late evening: used to roll the date forward
    ['2026-09-10T00:30', { date: '2026-09-10', time: '00:30' }], // early morning: used to roll the date back
    ['2026-09-10T15:00:00', { date: '2026-09-10', time: '15:00' }],
    ['2026-12-31T23:59', { date: '2026-12-31', time: '23:59' }]
  ]) {
    assert.deepEqual(splitDateTimeValue(value), expected, `naive value ${value} in TZ=${process.env.TZ}`);

    // Round-trip: what the form would re-serialize must equal the original.
    const { date, time } = splitDateTimeValue(value);
    assert.equal(`${date}T${time}`, value.slice(0, 16));
  }

  // Empty / invalid input is safe.
  assert.deepEqual(splitDateTimeValue(''), { date: '', time: '' });
  assert.deepEqual(splitDateTimeValue(null), { date: '', time: '' });
  assert.deepEqual(splitDateTimeValue('not-a-date'), { date: '', time: '' });
}

function assertAttachmentPathRetained() {
  const withPath = normalizeEvent({
    title: 'Poster event',
    start: '2026-09-10T15:00',
    attachment: {
      name: 'poster.png',
      type: 'image/png',
      url: 'https://example.com/storage/v1/object/public/event-attachments/x.png',
      path: 'tenants/pma-consulting/events/evt_1/poster-abc.png',
      size: 2048
    }
  });

  assert.equal(withPath.attachment.path, 'tenants/pma-consulting/events/evt_1/poster-abc.png');
  assert.equal(withPath.attachment.size, 2048);

  // Metadata-free attachments still normalize to name/type/url only.
  const withoutPath = normalizeEvent({
    title: 'Poster event',
    start: '2026-09-10T15:00',
    attachment: {
      name: 'poster.png',
      type: 'image/png',
      url: 'https://example.com/storage/v1/object/public/event-attachments/x.png'
    }
  });
  assert.deepEqual(Object.keys(withoutPath.attachment).sort(), ['name', 'type', 'url']);

  // Invalid attachments are still rejected.
  assert.equal(
    normalizeEvent({ title: 't', start: '2026-09-10', attachment: { name: 'x', type: 'text/plain', url: 'nope' } }).attachment,
    null
  );
}

assertDateTimeRoundTrips();
assertAttachmentPathRetained();

if (!process.env.M_EVENTS_TEST_TZ_CHILD) {
  runInZones();
  console.log('client event-form tests passed (all timezones)');
}
