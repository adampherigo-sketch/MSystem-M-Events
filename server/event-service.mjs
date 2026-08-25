import { normalizeEvent, VALID_STATUSES, validateEvent } from '../src/core/event-model.js';
import { NotFoundError, ValidationError } from './errors.mjs';

function validate(event) {
  const result = validateEvent(event);
  if (!result.valid) {
    throw new ValidationError('Event validation failed.', result.errors);
  }
}

function assertInput(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Event input must be an object.');
  }

  if (input.allDay !== undefined && typeof input.allDay !== 'boolean') {
    throw new ValidationError('Event allDay must be boolean.');
  }

  if (input.status !== undefined && !VALID_STATUSES.has(input.status)) {
    throw new ValidationError('Event status is invalid.');
  }

  if (input.location !== undefined && (!input.location || typeof input.location !== 'object' || Array.isArray(input.location))) {
    throw new ValidationError('Event location must be an object.');
  }
}

export class EventService {
  constructor({ repository }) {
    this.repository = repository;
  }

  async getEvents(tenantId = '') {
    return this.repository.getEvents(tenantId);
  }

  async getEvent(tenantId, id = tenantId) {
    if (arguments.length === 1) return this.repository.getEvent(id);
    return this.repository.getEvent(tenantId, id);
  }

  async createEvent(tenantId, input = tenantId) {
    if (arguments.length === 1) {
      input = tenantId;
      tenantId = '';
    }
    assertInput(input);
    const event = normalizeEvent({ ...input, ...(tenantId ? { tenantId } : {}) });
    validate(event);
    return this.repository.createEvent(tenantId, event);
  }

  async updateEvent(tenantId, id, patch) {
    if (arguments.length === 2) {
      patch = id;
      id = tenantId;
      tenantId = '';
    }
    assertInput(patch, { partial: true });
    const existing = await this.repository.getEvent(tenantId, id);
    const { tenantId: ignoredTenantId, ...safePatch } = patch;
    const event = normalizeEvent({
      ...existing,
      ...safePatch,
      ...(tenantId ? { tenantId } : {}),
      id: existing.id,
      createdAt: existing.createdAt
    });
    validate(event);
    return this.repository.updateEvent(tenantId, id, event);
  }

  async deleteEvent(tenantId, id = tenantId) {
    if (arguments.length === 1) tenantId = '';
    return this.repository.deleteEvent(tenantId, id);
  }

  async getPublicEvents(tenantId = '') {
    const events = await this.repository.getEvents(tenantId);
    return events
      .filter((event) => event.status === 'published')
      .map(({ id, title, description, start, end, allDay, location, category, registrationUrl }) => ({
        id,
        title,
        description,
        start,
        end,
        allDay,
        location,
        category,
        registrationUrl
      }));
  }
}
