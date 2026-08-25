import { normalizeEvent } from '../core/event-model.js';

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

  const event = normalizeEvent({
    id: row.id,
    tenantId: row.tenant_id,
    title: row.title,
    description: row.description,
    start: row.start_at,
    end: row.end_at ?? '',
    allDay: toBoolean(row.all_day),
    location: {
      name: toEmptyString(row.location_name),
      address: toEmptyString(row.location_address)
    },
    category: row.category,
    registrationUrl: row.registration_url,
    attachment: row.attachment,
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
    start_at: toNullable(source.start ?? null),
    end_at: toNullable(source.end ?? null),
    all_day: Boolean(source.allDay),
    location_name: toNullable(source.location?.name ?? null),
    location_address: toNullable(source.location?.address ?? null),
    category: toNullable(source.category ?? null),
    registration_url: toNullable(source.registrationUrl ?? null),
    attachment: source.attachment || null,
    status: source.status ?? 'draft',
    published_at: toNullable(source.publishedAt ?? null)
  };
}
