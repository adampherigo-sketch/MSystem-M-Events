import {
  normalizeEvent,
  validateEvent
} from '../core/event-model.js';

function normalizeBaseUrl(baseUrl) {
  if (!baseUrl || typeof baseUrl !== 'string') {
    throw new TypeError('HTTP event provider requires a base URL.');
  }

  const url = new URL(baseUrl, globalThis.location?.href || 'http://localhost/');
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new TypeError('HTTP event provider URL must use http or https.');
  }

  return url.href.endsWith('/') ? url.href : `${url.href}/`;
}

function eventFromResponse(payload) {
  const event = payload?.event || payload;
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    throw new Error('Remote event response was invalid.');
  }
  return normalizeEvent(event);
}

function eventsFromResponse(payload) {
  const events = Array.isArray(payload) ? payload : payload?.events;
  if (!Array.isArray(events)) {
    throw new Error('Remote events response was invalid.');
  }
  return events.map((event) => normalizeEvent(event));
}

export class HttpEventProvider {
  constructor({ baseUrl, headers = {}, timeoutMs = 10000, fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
    this.baseUrl = normalizeBaseUrl(baseUrl);
    this.headers = { ...headers };
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;

    if (typeof this.fetchImpl !== 'function') {
      throw new TypeError('HTTP event provider requires fetch.');
    }
  }

  async request(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(new URL(path, this.baseUrl), {
        ...options,
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...this.headers,
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...options.headers
        },
        signal: controller.signal
      });

      const text = await response.text();
      let payload = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          throw new Error('Remote event response was invalid.');
        }
      }

      if (!response.ok) {
        throw new Error('Remote event request failed.');
      }

      return payload;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Remote event request timed out.');
      }
      if (error.message === 'Remote event response was invalid.' || error.message === 'Remote event request failed.') {
        throw error;
      }
      throw new Error('Unable to reach the remote event service.');
    } finally {
      clearTimeout(timeout);
    }
  }

  async getEvents() {
    return eventsFromResponse(await this.request('events'));
  }

  async getEvent(id) {
    return eventFromResponse(await this.request(`events/${encodeURIComponent(id)}`));
  }

  async createEvent(input) {
    const event = normalizeEvent(input);
    const validation = validateEvent(event);
    if (!validation.valid) {
      return { ok: false, errors: validation.errors, event: null };
    }

    const payload = await this.request('events', {
      method: 'POST',
      body: JSON.stringify(event)
    });

    return { ok: true, errors: [], event: eventFromResponse(payload) };
  }

  async updateEvent(id, patch) {
    const payload = await this.request(`events/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch)
    });
    const event = eventFromResponse(payload);
    const validation = validateEvent(event);

    if (!validation.valid) {
      return { ok: false, errors: validation.errors, event: null };
    }

    return { ok: true, errors: [], event };
  }

  async deleteEvent(id) {
    await this.request(`events/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return true;
  }
}
