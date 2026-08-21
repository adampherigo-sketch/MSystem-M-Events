import {
  normalizeEvent,
  validateEvent
} from '../core/event-model.js';

const STORAGE_KEY = 'mEventsData';
const CURRENT_VERSION = 1;

function emptyStore() {
  return {
    version: CURRENT_VERSION,
    events: []
  };
}

function readStore() {
  const raw = localStorage.getItem(STORAGE_KEY);

  if (!raw) {
    return emptyStore();
  }

  try {
    const parsed = JSON.parse(raw);
    return {
      version: CURRENT_VERSION,
      events: Array.isArray(parsed.events) ? parsed.events : []
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(store) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function validationResult(event) {
  const validation = validateEvent(event);
  if (validation.valid) {
    return null;
  }

  return {
    ok: false,
    errors: validation.errors,
    event: null
  };
}

export class LocalEventProvider {
  async getEvents() {
    return readStore().events;
  }

  async getEvent(id) {
    return readStore().events.find((event) => event.id === id) || null;
  }

  async createEvent(input) {
    const event = normalizeEvent(input);
    const invalid = validationResult(event);
    if (invalid) {
      return invalid;
    }

    const store = readStore();
    store.events.push(event);
    writeStore(store);

    return {
      ok: true,
      errors: [],
      event
    };
  }

  async updateEvent(id, patch) {
    const store = readStore();
    const index = store.events.findIndex((event) => event.id === id);

    if (index === -1) {
      return {
        ok: false,
        errors: ['Event not found.'],
        event: null
      };
    }

    const nextEvent = normalizeEvent({
      ...store.events[index],
      ...patch,
      id,
      createdAt: store.events[index].createdAt
    });
    const invalid = validationResult(nextEvent);
    if (invalid) {
      return invalid;
    }

    store.events[index] = nextEvent;
    writeStore(store);

    return {
      ok: true,
      errors: [],
      event: nextEvent
    };
  }

  async deleteEvent(id) {
    const store = readStore();
    const nextEvents = store.events.filter((event) => event.id !== id);

    if (nextEvents.length === store.events.length) {
      return false;
    }

    store.events = nextEvents;
    writeStore(store);
    return true;
  }
}
