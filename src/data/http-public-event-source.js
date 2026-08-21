import { projectPublicEvents } from './public-event-source.js';

function validateFeedUrl(feedUrl) {
  if (!feedUrl || typeof feedUrl !== 'string') {
    throw new TypeError('Public feed source requires a feed URL.');
  }

  const url = new URL(feedUrl, globalThis.location?.href || 'http://localhost/');
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new TypeError('Public feed URL must use http or https.');
  }

  return url;
}

export class HttpPublicEventSource {
  constructor({ feedUrl, headers = {}, timeoutMs = 10000, fetchImpl = globalThis.fetch?.bind(globalThis) } = {}) {
    this.feedUrl = validateFeedUrl(feedUrl);
    this.headers = { ...headers };
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;

    if (typeof this.fetchImpl !== 'function') {
      throw new TypeError('HTTP public source requires fetch.');
    }
  }

  async getPublicEvents() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(this.feedUrl, {
        headers: {
          Accept: 'application/json',
          ...this.headers
        },
        signal: controller.signal
      });
      const text = await response.text();
      let payload;

      try {
        payload = text ? JSON.parse(text) : [];
      } catch {
        throw new Error('Public event feed was invalid.');
      }

      if (!response.ok) {
        throw new Error('Public event feed request failed.');
      }

      const events = Array.isArray(payload) ? payload : payload?.events;
      if (!Array.isArray(events)) {
        throw new Error('Public event feed was invalid.');
      }

      return projectPublicEvents(events, { allowStatusless: true });
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Public event feed request timed out.');
      }
      if (error.message === 'Public event feed was invalid.' || error.message === 'Public event feed request failed.') {
        throw error;
      }
      throw new Error('Unable to load the public event feed.');
    } finally {
      clearTimeout(timeout);
    }
  }
}
