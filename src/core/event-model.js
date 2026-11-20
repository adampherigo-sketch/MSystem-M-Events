export const VALID_STATUSES = new Set([
  'draft',
  'published',
  'cancelled',
  'archived'
]);

export const VALID_ATTACHMENT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf'
]);

function normalizeAttachment(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return null;
  }

  const name = String(input.name || '').trim().replace(/[\\/]/g, '_');
  const type = String(input.type || '').trim().toLowerCase();
  const url = String(input.url || '').trim();

  if (!name || !VALID_ATTACHMENT_TYPES.has(type) || !/^https?:\/\/.+/.test(url)) {
    return null;
  }

  const attachment = { name, type, url };

  // Preserve the storage-object metadata when the caller supplied it. `path` is
  // what the attachment service needs to delete a replaced/removed file; public
  // projections (public-event-source, event-service.getPublicEvents) already
  // strip everything except name/type/url, so this is never exposed publicly.
  if (input.path) {
    attachment.path = String(input.path);
  }
  if (Number.isFinite(input.size)) {
    attachment.size = Number(input.size);
  }

  return attachment;
}

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,119}$/;
export const MAX_DETAILS = 20;

// Lowercase, hyphen-separated public id. Returns '' when nothing usable remains.
export function normalizeSlug(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function normalizeDetails(value) {
  const list = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split('\n')
      : [];

  return list
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, MAX_DETAILS);
}

function makeId() {
  if (globalThis.crypto?.randomUUID) {
    return `evt_${globalThis.crypto.randomUUID()}`;
  }

  return `evt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeEvent(input = {}) {
  const now = new Date().toISOString();

  const status = VALID_STATUSES.has(input.status)
    ? input.status
    : 'draft';

  return {
    id: input.id || makeId(),
    ...(input.tenantId ? { tenantId: String(input.tenantId) } : {}),

    title: String(input.title || '').trim(),
    description: String(input.description || '').trim(),

    start: input.start || '',
    end: input.end || '',
    allDay: Boolean(input.allDay),

    location: {
      name: String(input.location?.name || '').trim(),
      address: String(input.location?.address || '').trim()
    },

    category: String(input.category || '').trim(),
    registrationUrl: String(input.registrationUrl || '').trim(),
    attachment: normalizeAttachment(input.attachment),

    slug: normalizeSlug(input.slug),
    role: String(input.role || '').trim(),
    lastEntry: String(input.lastEntry || '').trim(),
    details: normalizeDetails(input.details),
    calendarPoster: Boolean(input.calendarPoster),

    status,

    createdAt: input.createdAt || now,
    updatedAt: input.updatedAt || now,

    publishedAt:
      status === 'published'
        ? input.publishedAt || now
        : input.publishedAt || null
  };
}

export function validateEvent(event) {
  const errors = [];

  if (!event.title) {
    errors.push('Event title is required.');
  }

  if (!event.start) {
    errors.push('Event start date is required.');
  } else if (Number.isNaN(new Date(event.start).getTime())) {
    errors.push('Event start date is invalid.');
  }

  if (event.registrationUrl && !/^https?:\/\/.+/.test(event.registrationUrl)) {
    errors.push('Registration URL must start with http:// or https://.');
  }

  if (event.slug && !SLUG_PATTERN.test(event.slug)) {
    errors.push('Public ID may only use lowercase letters, numbers and hyphens.');
  }

  if (event.lastEntry && event.lastEntry.length > 40) {
    errors.push('Last entry must be 40 characters or fewer.');
  }

  if (event.attachment) {
    if (!event.attachment.name || !VALID_ATTACHMENT_TYPES.has(event.attachment.type)) {
      errors.push('Event attachment type is invalid.');
    }

    if (!/^https?:\/\/.+/.test(event.attachment.url || '')) {
      errors.push('Event attachment URL is invalid.');
    }
  }

  if (event.end && new Date(event.end) < new Date(event.start)) {
    errors.push('Event end date cannot be before the start date.');
  }

  if (event.end && Number.isNaN(new Date(event.end).getTime())) {
    errors.push('Event end date is invalid.');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
