/**
 * M-Events timezone contract
 * -------------------------
 * An event's `start` / `end` are **floating civil date-times**: a wall-clock
 * reading with no timezone, e.g. `"2026-09-10T19:00"` for a timed event or
 * `"2026-09-10"` for an all-day / date-only event. They denote the same clock
 * reading for every viewer (like "lunch at noon"), which is how the rest of the
 * app already treats them — the JSON dev store, the Postgres `*_value TEXT`
 * columns (see README "P2.6"), the admin + embed calendars, and the event form
 * all round-trip the exact digits without any conversion.
 *
 * The production Supabase `events` table stores `start_at` / `end_at` as
 * `timestamp with time zone`. Sending a naive string to a `timestamptz` column
 * makes PostgREST/Postgres anchor it to the session timezone (UTC) and return an
 * absolute instant, which the form would then re-localise to the admin's browser
 * timezone — shifting the time on every edit.
 *
 * These helpers isolate that mismatch at the Supabase REST boundary:
 *  - on write, the civil wall-clock digits are anchored to `Z` (UTC) so a
 *    `timestamptz` column cannot move them;
 *  - on read, the same UTC wall-clock digits are read straight back out.
 *
 * This is a storage *encoding* only — it is not a claim about the true UTC
 * instant of the event. If M-Events ever needs cross-timezone conversion
 * (e.g. "3pm Eastern = 12pm your time"), that requires an explicit per-event or
 * per-tenant IANA timezone plus DST-aware offset math; it is deliberately out of
 * scope here and unnecessary for the current floating-time behaviour.
 */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const CIVIL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;
const HAS_ZONE = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

/**
 * Civil `start` / `end` value -> the string to send to a Supabase `timestamptz`
 * column. Returns `null` for empty input so nullable columns stay null.
 */
export function toStorageTimestamp(value) {
  if (value == null) {
    return null;
  }

  const raw = String(value).trim();
  if (!raw) {
    return null;
  }

  // All-day / date-only: store the plain date. Postgres anchors it to
  // 00:00:00+00 and fromStorageTimestamp strips it back to the date.
  if (DATE_ONLY.test(raw)) {
    return raw;
  }

  const civil = CIVIL_DATETIME.exec(raw);
  if (civil) {
    const [, year, month, day, hour, minute, second] = civil;
    return `${year}-${month}-${day}T${hour}:${minute}:${second || '00'}Z`;
  }

  // Already carries an offset, or an unexpected shape: leave it untouched.
  return raw;
}

/**
 * A Supabase `timestamptz` value (e.g. `"2026-09-10T19:00:00+00:00"`) -> the
 * civil `start` / `end` string the rest of the app expects.
 *
 * `allDay` events collapse to `"YYYY-MM-DD"`; timed events become
 * `"YYYY-MM-DDTHH:mm"`. Uses UTC accessors so the result never depends on the
 * machine timezone.
 */
export function fromStorageTimestamp(value, { allDay = false } = {}) {
  if (value == null) {
    return '';
  }

  const raw = String(value).trim();
  if (!raw) {
    return '';
  }

  if (DATE_ONLY.test(raw)) {
    return raw;
  }

  let year;
  let month;
  let day;
  let hour;
  let minute;

  if (HAS_ZONE.test(raw)) {
    const instant = new Date(raw);
    if (Number.isNaN(instant.getTime())) {
      return raw;
    }
    year = instant.getUTCFullYear();
    month = instant.getUTCMonth() + 1;
    day = instant.getUTCDate();
    hour = instant.getUTCHours();
    minute = instant.getUTCMinutes();
  } else {
    const civil = CIVIL_DATETIME.exec(raw);
    if (!civil) {
      return raw;
    }
    year = Number(civil[1]);
    month = Number(civil[2]);
    day = Number(civil[3]);
    hour = Number(civil[4]);
    minute = Number(civil[5]);
  }

  const pad = (input) => String(input).padStart(2, '0');
  const date = `${year}-${pad(month)}-${pad(day)}`;
  return allDay ? date : `${date}T${pad(hour)}:${pad(minute)}`;
}
