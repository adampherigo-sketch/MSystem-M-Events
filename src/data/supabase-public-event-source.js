import { projectPublicEvents } from './public-event-source.js';
import { eventFromSupabase } from './supabase-event-mapper.js';

function validateSupabaseUrl(url) {
  if (!url || typeof url !== 'string') {
    throw new TypeError('Supabase public source requires a URL.');
  }

  const parsedUrl = new URL(url);
  if (parsedUrl.protocol !== 'https:') {
    throw new TypeError('Supabase public URL must use https.');
  }

  return parsedUrl;
}

export class SupabasePublicEventSource {
  constructor({
    url,
    publishableKey,
    tenantId = 'pma-consulting',
    timeoutMs = 10000,
    fetchImpl = globalThis.fetch?.bind(globalThis)
  } = {}) {
    this.url = validateSupabaseUrl(url);
    this.publishableKey = publishableKey;
    this.tenantId = tenantId;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;

    if (!this.publishableKey || typeof this.publishableKey !== 'string') {
      throw new TypeError('Supabase public source requires a publishable key.');
    }

    if (typeof this.fetchImpl !== 'function') {
      throw new TypeError('Supabase public source requires fetch.');
    }
  }

  async getPublicEvents() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    const endpoint = new URL('/rest/v1/events', this.url);
    endpoint.search = new URLSearchParams({
      select: '*',
      tenant_id: `eq.${this.tenantId}`,
      status: 'eq.published',
      order: 'start_at.asc'
    }).toString();

    try {
      const response = await this.fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          apikey: this.publishableKey
        },
        signal: controller.signal
      });

      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new Error('Supabase event response was invalid.');
      }

      if (!response.ok) {
        if (globalThis.console && typeof globalThis.console.error === 'function') {
          const detail = payload && typeof payload === 'object'
            ? [payload.message, payload.details, payload.hint, payload.code].filter(Boolean).join(' · ')
            : '';
          globalThis.console.error('[M-Events] Supabase public events request failed', {
            status: response.status,
            detail: detail || null
          });
        }
        throw new Error('Supabase event request failed.');
      }

      if (!Array.isArray(payload)) {
        throw new Error('Supabase event response was invalid.');
      }

      const events = payload.map((row) => eventFromSupabase(row));
      return projectPublicEvents(events);
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Supabase event request timed out.');
      }

      if (
        error.message === 'Supabase event response was invalid.' ||
        error.message === 'Supabase event request failed.'
      ) {
        throw error;
      }

      if (error instanceof TypeError) {
        throw new Error('Unable to reach Supabase.');
      }

      throw new Error('Unable to reach Supabase.');
    } finally {
      clearTimeout(timeout);
    }
  }
}
