import {
  normalizeEvent,
  validateEvent
} from '../core/event-model.js';
import {
  eventFromSupabase,
  eventToSupabase
} from './supabase-event-mapper.js';

function normalizeSupabaseUrl(url) {
  if (!url || typeof url !== 'string') {
    throw new TypeError('Supabase event provider requires a URL.');
  }

  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:') {
    throw new TypeError('Supabase event provider URL must use https.');
  }

  return parsedUrl.href.endsWith('/') ? parsedUrl.href : `${parsedUrl.href}/`;
}

function readSingleRow(payload) {
  if (Array.isArray(payload)) {
    return payload[0] ?? null;
  }

  return payload && typeof payload === 'object' ? payload : null;
}

// PostgREST returns a JSON body ({ message, details, hint, code }) on failure.
// Keep that detail attached to the error and log it for debugging, but never
// put it in front of end users (callers surface a generic message).
function describeSupabaseError(payload) {
  if (payload && typeof payload === 'object') {
    return [payload.message, payload.details, payload.hint, payload.code]
      .filter(Boolean)
      .join(' · ');
  }

  return typeof payload === 'string' ? payload : '';
}

function supabaseRequestError(status, payload, path, method) {
  const detail = describeSupabaseError(payload);

  if (globalThis.console && typeof globalThis.console.error === 'function') {
    globalThis.console.error('[M-Events] Supabase REST request failed', {
      method: method || 'GET',
      path: String(path),
      status,
      detail: detail || null
    });
  }

  const error = new Error(`Supabase event request failed (HTTP ${status}).`);
  error.expected = true;
  error.status = status;
  error.detail = detail;
  return error;
}

export class SupabaseEventProvider {
  constructor({
    url,
    publishableKey,
    accessToken = null,
    getAccessToken = null,
    tenantId = 'pma-consulting',
    timeoutMs = 10000,
    fetchImpl = globalThis.fetch?.bind(globalThis)
  } = {}) {
    this.url = normalizeSupabaseUrl(url);
    this.publishableKey = publishableKey;
    this.accessToken = accessToken;
    this.getAccessToken = typeof getAccessToken === 'function' ? getAccessToken : null;
    this.tenantId = tenantId;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;

    if (!this.publishableKey || typeof this.publishableKey !== 'string') {
      throw new TypeError('Supabase event provider requires a publishable key.');
    }

    if (typeof this.fetchImpl !== 'function') {
      throw new TypeError('Supabase event provider requires fetch.');
    }
  }

  async resolveAccessToken() {
    if (this.getAccessToken) {
      return this.getAccessToken();
    }

    return this.accessToken || null;
  }

  async request(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    const accessToken = await this.resolveAccessToken();

    try {
      const requestHeaders = {
        Accept: 'application/json',
        apikey: this.publishableKey,
        ...options.headers
      };

      if (accessToken) {
        requestHeaders.Authorization = `Bearer ${accessToken}`;
      }

      if (options.body) {
        requestHeaders['Content-Type'] = 'application/json';
      }

      if (
        options.method === 'POST' ||
        options.method === 'PATCH' ||
        options.method === 'DELETE'
      ) {
        requestHeaders.Prefer = requestHeaders.Prefer || 'return=representation';
      }

      const response = await this.fetchImpl(new URL(path, this.url), {
        ...options,
        headers: requestHeaders,
        signal: controller.signal
      });

      const text = await response.text();
      let payload = null;

      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          const invalid = new Error('Supabase event response was invalid.');
          invalid.expected = true;
          throw invalid;
        }
      }

      if (!response.ok) {
        throw supabaseRequestError(response.status, payload, path, options.method);
      }

      return payload;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Supabase event request timed out.');
      }

      if (error.expected) {
        throw error;
      }

      throw new Error('Unable to reach Supabase.');
    } finally {
      clearTimeout(timeout);
    }
  }

  async getEvents() {
    const url = new URL('/rest/v1/events', this.url);
    url.search = new URLSearchParams({
      select: '*',
      tenant_id: `eq.${this.tenantId}`,
      order: 'start_at.asc'
    }).toString();

    const payload = await this.request(url.toString(), { method: 'GET' });
    const rows = Array.isArray(payload) ? payload : [];

    return rows.map((row) => eventFromSupabase(row));
  }

  async getEvent(id) {
    const url = new URL('/rest/v1/events', this.url);
    url.search = new URLSearchParams({
      select: '*',
      id: `eq.${id}`,
      tenant_id: `eq.${this.tenantId}`
    }).toString();

    const payload = await this.request(url.toString(), { method: 'GET' });
    const rows = Array.isArray(payload) ? payload : [];

    return rows.length > 0 ? eventFromSupabase(rows[0]) : null;
  }

  async createEvent(input) {
    const event = normalizeEvent({
      ...input,
      tenantId: this.tenantId
    });
    const validation = validateEvent(event);

    if (!validation.valid) {
      return {
        ok: false,
        errors: validation.errors,
        event: null
      };
    }

    const url = new URL('/rest/v1/events', this.url);
    const payload = await this.request(url.toString(), {
      method: 'POST',
      body: JSON.stringify(eventToSupabase(event))
    });
    const row = readSingleRow(payload);

    if (!row) {
      throw new Error('Supabase event response was invalid.');
    }

    return {
      ok: true,
      errors: [],
      event: eventFromSupabase(row)
    };
  }

  async updateEvent(id, patch) {
    const existing = await this.getEvent(id);
    if (!existing) {
      return {
        ok: false,
        errors: ['Event not found.'],
        event: null
      };
    }

    const merged = normalizeEvent({
      ...existing,
      ...patch,
      id,
      tenantId: this.tenantId,
      createdAt: existing.createdAt
    });
    const validation = validateEvent(merged);

    if (!validation.valid) {
      return {
        ok: false,
        errors: validation.errors,
        event: null
      };
    }

    const url = new URL('/rest/v1/events', this.url);
    url.search = new URLSearchParams({
      id: `eq.${id}`,
      tenant_id: `eq.${this.tenantId}`
    }).toString();

    const payload = await this.request(url.toString(), {
      method: 'PATCH',
      body: JSON.stringify(eventToSupabase(merged))
    });
    const row = readSingleRow(payload);

    if (!row) {
      throw new Error('Supabase event response was invalid.');
    }

    return {
      ok: true,
      errors: [],
      event: eventFromSupabase(row)
    };
  }

  async deleteEvent(id) {
    const existing = await this.getEvent(id);
    if (!existing) {
      return false;
    }

    const url = new URL('/rest/v1/events', this.url);
    url.search = new URLSearchParams({
      id: `eq.${id}`,
      tenant_id: `eq.${this.tenantId}`
    }).toString();

    await this.request(url.toString(), { method: 'DELETE' });
    return true;
  }
}
