const VALID_STATUSES = new Set([
  'draft',
  'published',
  'cancelled',
  'archived'
]);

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

    status,

    createdAt: input.createdAt || now,
    updatedAt: now,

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
  }

  if (event.registrationUrl && !/^https?:\/\/.+/.test(event.registrationUrl)) {
    errors.push('Registration URL must start with http:// or https://.');
  }

  if (event.end && new Date(event.end) < new Date(event.start)) {
    errors.push('Event end date cannot be before the start date.');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
