import { normalizeEvent, validateEvent } from '../src/core/event-model.js';

const BODY_LIMIT = 64 * 1024;
const ADMIN_ORIGINS = new Set([
  'http://localhost:8080',
  'http://127.0.0.1:8080',
  'http://localhost:8081',
  'http://127.0.0.1:8081'
]);

function jsonHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    ...extra
  };
}

function publicEvent(event) {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    location: event.location,
    category: event.category,
    registrationUrl: event.registrationUrl
  };
}

function response(status, payload, headers = {}) {
  return {
    status,
    headers: jsonHeaders(headers),
    body: JSON.stringify(payload)
  };
}

async function parseJsonBody(request) {
  const contentType = request.headers['content-type'] || '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return { error: response(415, { error: 'Content-Type must be application/json.' }) };
  }

  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > BODY_LIMIT) {
      return { error: response(413, { error: 'Request body is too large.' }) };
    }
    chunks.push(chunk);
  }

  try {
    return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { error: response(400, { error: 'Request body must be valid JSON.' }) };
  }
}

function corsHeaders(path, origin) {
  if (path === '/api/public/events') {
    return { 'Access-Control-Allow-Origin': '*' };
  }

  if (origin && ADMIN_ORIGINS.has(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      Vary: 'Origin'
    };
  }

  return {};
}

function isAdminPath(path) {
  return path === '/api/events' || path.startsWith('/api/events/');
}

export function createApiRouter({ store }) {
  return async function route(request) {
    const url = new URL(request.url, 'http://127.0.0.1');
    const path = url.pathname;
    const origin = request.headers.origin;
    const cors = corsHeaders(path, origin);

    if (request.method === 'OPTIONS' && (isAdminPath(path) || path === '/api/public/events')) {
      const allowOrigin = cors['Access-Control-Allow-Origin'];
      return {
        status: allowOrigin ? 204 : 403,
        headers: {
          ...cors,
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        },
        body: ''
      };
    }

    if (path === '/api/health' && request.method === 'GET') {
      return response(200, { ok: true, service: 'm-events-dev-api' });
    }

    if (path === '/api/public/events') {
      if (request.method !== 'GET') {
        return response(405, { error: 'Method not allowed.' }, cors);
      }

      const data = await store.read();
      return response(200, data.events.filter((event) => event.status === 'published').map(publicEvent), cors);
    }

    if (path === '/api/events') {
      if (request.method === 'GET') {
        const data = await store.read();
        return response(200, { events: data.events }, cors);
      }

      if (request.method === 'POST') {
        const parsed = await parseJsonBody(request);
        if (parsed.error) return { ...parsed.error, headers: { ...parsed.error.headers, ...cors } };

        const event = normalizeEvent(parsed.value);
        const validation = validateEvent(event);
        if (!validation.valid) {
          return response(400, { error: 'Event validation failed.', errors: validation.errors }, cors);
        }

        await store.update((data) => ({ ...data, events: [...data.events, event] }));
        return response(201, { event }, cors);
      }

      return response(405, { error: 'Method not allowed.' }, cors);
    }

    const eventMatch = path.match(/^\/api\/events\/([^/]+)$/);
    if (eventMatch) {
      const id = decodeURIComponent(eventMatch[1]);
      const data = await store.read();
      const existing = data.events.find((event) => event.id === id);

      if (request.method === 'GET') {
        return existing
          ? response(200, { event: existing }, cors)
          : response(404, { error: 'Event not found.' }, cors);
      }

      if (!existing) {
        return response(404, { error: 'Event not found.' }, cors);
      }

      if (request.method === 'PATCH') {
        const parsed = await parseJsonBody(request);
        if (parsed.error) return { ...parsed.error, headers: { ...parsed.error.headers, ...cors } };

        const event = normalizeEvent({
          ...existing,
          ...parsed.value,
          id,
          createdAt: existing.createdAt
        });
        const validation = validateEvent(event);
        if (!validation.valid) {
          return response(400, { error: 'Event validation failed.', errors: validation.errors }, cors);
        }

        await store.update((current) => ({
          ...current,
          events: current.events.map((item) => item.id === id ? event : item)
        }));
        return response(200, { event }, cors);
      }

      if (request.method === 'DELETE') {
        await store.update((current) => ({
          ...current,
          events: current.events.filter((item) => item.id !== id)
        }));
        return response(200, { ok: true }, cors);
      }

      return response(405, { error: 'Method not allowed.' }, cors);
    }

    return response(404, { error: 'Not found.' }, cors);
  };
}
