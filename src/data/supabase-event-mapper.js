import { normalizeEvent } from '../core/event-model.js';
import { fromStorageTimestamp, toStorageTimestamp } from './civil-time.js';

function toEmptyString(value) {
  return value == null ? '' : String(value);
}

function toNullable(value) {
  return value === undefined || value === null || value === '' ? null : value;
}

function toBoolean(value) {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    return value.toLowerCase() === 'true' || value === '1';
  }

  return Boolean(value);
}

export function eventFromSupabase(row) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    throw new TypeError('Supabase event row must be an object.');
  }

  const allDay = toBoolean(row.all_day);

  const event = normalizeEvent({
    id: row.id,
    tenantId: row.tenant_id,
    title: row.title,
    description: row.description,
    // Supabase stores these as timestamptz; decode back to the floating civil
    // string the rest of M-Events uses (see civil-time.js).
    start: fromStorageTimestamp(row.start_at, { allDay }),
    end: fromStorageTimestamp(row.end_at, { allDay }),
    allDay,
    location: {
      name: toEmptyString(row.location_name),
      address: toEmptyString(row.location_address)
    },
    category: row.category,
    registrationUrl: row.registration_url,
    attachment: row.attachment,
    slug: row.slug,
    role: row.role,
    lastEntry: row.last_entry,
    details: row.details,
    calendarPoster: toBoolean(row.calendar_poster),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at
  });

  return event;
}

export function eventToSupabase(event) {
  const source = event ?? {};

  return {
    tenant_id: source.tenantId || 'pma-consulting',
    title: source.title ?? '',
    description: toNullable(source.description ?? null),
    // Anchor the civil wall-clock to UTC so the timestamptz column round-trips
    // the exact date/time without drift (see civil-time.js).
    start_at: toStorageTimestamp(source.start ?? null),
    end_at: toStorageTimestamp(source.end ?? null),
    all_day: Boolean(source.allDay),
    location_name: toNullable(source.location?.name ?? null),
    location_address: toNullable(source.location?.address ?? null),
    category: toNullable(source.category ?? null),
    registration_url: toNullable(source.registrationUrl ?? null),
    attachment: source.attachment || null,
    slug: toNullable(source.slug ?? null),
    role: toNullable(source.role ?? null),
    last_entry: toNullable(source.lastEntry ?? null),
    details: Array.isArray(source.details) ? source.details : [],
    calendar_poster: Boolean(source.calendarPoster),
    status: source.status ?? 'draft',
    published_at: toNullable(source.publishedAt ?? null)
  };
}
