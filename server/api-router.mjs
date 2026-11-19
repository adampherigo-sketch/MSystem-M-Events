import { randomUUID } from 'node:crypto';
import { ValidationError, NotFoundError, StorageError } from './errors.mjs';
import { isAuthPath, requireAuthentication, validateMutationOrigin } from './auth/auth-middleware.mjs';

function response(status, payload, requestId, headers = {}) {
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'X-Request-Id': requestId,
      ...headers
    },
    body: JSON.stringify(payload)
  };
}

function errorResponse(status, code, message, requestId, headers = {}, details = undefined) {
  const error = { code, message };
  if (details?.length) error.details = details;
  return response(status, { error }, requestId, headers);
}

function corsHeaders(path, origin, adminOrigins) {
  if (path === '/api/public/events' || publicTenantPath(path)) return { 'Access-Control-Allow-Origin': '*' };
  if (origin && adminOrigins.has(origin)) return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    Vary: 'Origin'
  };
  return {};
}

function isAdminPath(path) {
  return path === '/api/events' || path.startsWith('/api/events/');
}

function publicTenantPath(path) {
  return path.match(/^\/api\/public\/([a-z0-9]+(?:-[a-z0-9]+)*)\/events$/);
}

function publicHeaders(path) {
  return path === '/api/public/events'
    ? { 'Cache-Control': 'no-store' }
    : { 'Cache-Control': 'no-store' };
}

async function parseJsonBody(request, limit, requestId, cors) {
  const contentType = request.headers['content-type'] || '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return { error: errorResponse(415, 'UNSUPPORTED_CONTENT_TYPE', 'Content-Type must be application/json.', requestId, cors) };
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) {
      return { error: errorResponse(413, 'REQUEST_BODY_TOO_LARGE', 'Request body is too large.', requestId, cors) };
    }
    chunks.push(chunk);
  }

  try {
    return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { error: errorResponse(400, 'INVALID_JSON', 'Request body must be valid JSON.', requestId, cors) };
  }
}

async function parseAttachmentBody(request, limit) {
  const contentType = request.headers['content-type'] || '';
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.[1] || contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.[2];
  if (!boundary) throw new ValidationError('Attachment upload must use multipart form data.');

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new ValidationError('Attachment exceeds the maximum size.');
    chunks.push(chunk);
  }

  const body = Buffer.concat(chunks);
  const marker = Buffer.from(`--${boundary}`);
  const start = body.indexOf(marker);
  const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), start);
  if (start < 0 || headerEnd < 0) throw new ValidationError('Attachment upload is invalid.');
  const end = body.indexOf(marker, headerEnd + 4);
  if (end < 0) throw new ValidationError('Attachment upload is invalid.');

  const headers = body.slice(start + marker.length, headerEnd).toString('utf8');
  const disposition = headers.match(/content-disposition:[^\r\n]*name="file"[^\r\n]*filename="([^"]*)"/i);
  const type = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim().toLowerCase() || '';
  if (!disposition) throw new ValidationError('Attachment file is missing.');

  const data = body.slice(headerEnd + 4, end - 2);
  return { name: disposition[1], type, size: data.length, data };
}

function mapError(error, requestId, cors) {
  if (error.code === 'AUTH_REQUIRED') return errorResponse(401, 'AUTH_REQUIRED', 'Authentication required.', requestId, cors);
  if (error.code === 'ORIGIN_NOT_ALLOWED') return errorResponse(403, 'ORIGIN_NOT_ALLOWED', 'Origin is not allowed.', requestId, cors);
  if (error.message === 'LOGIN_FAILED' || error.message === 'LOGIN_THROTTLED') return errorResponse(401, 'AUTH_FAILED', 'Unable to sign in.', requestId, cors);
  if (error instanceof ValidationError) return errorResponse(400, error.code, error.message, requestId, cors, error.details);
  if (error instanceof NotFoundError) return errorResponse(404, error.code, error.message, requestId, cors);
  if (error.code === 'STORAGE_ERROR') return errorResponse(503, 'ATTACHMENT_STORAGE_UNAVAILABLE', 'Attachment storage is unavailable.', requestId, cors);
  return errorResponse(500, 'SERVER_ERROR', 'Development API error.', requestId, cors);
}

async function requireAttachmentAuthentication(authService, supabaseTokenAuth, request) {
  if (request.headers.authorization) {
    const session = await supabaseTokenAuth?.authenticate(request);
    if (!session) {
      const error = new Error('Authentication required.');
      error.code = 'AUTH_REQUIRED';
      throw error;
    }
    return session;
  }
  return requireAuthentication(authService, request);
}

export function createApiRouter({ service, bodyLimit, adminOrigins, authService, tenantRepository = null, attachmentStore = null, supabaseTokenAuth = null, supabaseEventLookup = null }) {
  return async function route(request, requestId = randomUUID()) {
    const url = new URL(request.url, 'http://127.0.0.1');
    const path = url.pathname;
    const cors = corsHeaders(path, request.headers.origin, adminOrigins);
    const cache = publicHeaders(path);

    if (request.method === 'OPTIONS' && (isAdminPath(path) || isAuthPath(path) || path === '/api/public/events' || publicTenantPath(path))) {
      const allowed = Boolean(cors['Access-Control-Allow-Origin']);
      return {
        status: allowed ? 204 : 403,
        headers: { ...cors, 'X-Request-Id': requestId, 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization' },
        body: ''
      };
    }

    try {
      if (path === '/api/health' && request.method === 'GET') {
        return response(200, { ok: true, service: 'm-events-dev-api' }, requestId, { ...cache });
      }

      if (path === '/api/auth/login' && request.method === 'POST') {
        const parsed = await parseJsonBody(request, bodyLimit, requestId, cors);
        if (parsed.error) return parsed.error;
        const session = authService.login(parsed.value?.username, parsed.value?.password);
        const tenant = tenantRepository ? await tenantRepository.getTenant(session.tenantId) : null;
        return response(200, {
          authenticated: true,
          user: { username: authService.username },
          ...(tenant ? { tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug } } : {})
        }, requestId, {
          ...cors,
          'Set-Cookie': authService.sessionCookie(session.id, Math.floor(authService.sessions.ttlMs / 1000)),
          'Cache-Control': 'no-store'
        });
      }

      if (path === '/api/auth/logout' && request.method === 'POST') {
        validateMutationOrigin(request, adminOrigins);
        authService.logout(request);
        return response(200, { ok: true }, requestId, {
          ...cors,
          'Set-Cookie': authService.clearedCookie(),
          'Cache-Control': 'no-store'
        });
      }

      if (path === '/api/auth/session' && request.method === 'GET') {
        const session = authService.authenticate(request);
        const tenant = session && tenantRepository ? await tenantRepository.getTenant(session.tenantId) : null;
        return session
          ? response(200, { authenticated: true, user: { username: session.username }, ...(tenant ? { tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug } } : {}) }, requestId, { ...cors, 'Cache-Control': 'no-store' })
          : response(200, { authenticated: false }, requestId, { ...cors, 'Cache-Control': 'no-store' });
      }

      if (path === '/api/public/events') {
        if (request.method !== 'GET') return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.', requestId, cors);
        return response(200, await service.getPublicEvents(authService.tenantId || ''), requestId, { ...cors, ...cache });
      }

      const publicMatch = publicTenantPath(path);
      if (publicMatch) {
        if (request.method !== 'GET') return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.', requestId, cors);
        if (!tenantRepository) return errorResponse(404, 'NOT_FOUND', 'Not found.', requestId, cors);
        const tenant = await tenantRepository.getTenantBySlug(publicMatch[1]);
        return response(200, await service.getPublicEvents(tenant.id), requestId, { ...cors, ...cache });
      }

      if (path === '/api/events') {
        const session = requireAuthentication(authService, request);
        if (request.method === 'GET') return response(200, { events: await service.getEvents(session.tenantId || '') }, requestId, { ...cors, ...cache });
        if (request.method === 'POST') {
          validateMutationOrigin(request, adminOrigins);
          const parsed = await parseJsonBody(request, bodyLimit, requestId, cors);
          if (parsed.error) return parsed.error;
          return response(201, { event: await service.createEvent(session.tenantId || '', parsed.value) }, requestId, cors);
        }
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.', requestId, cors);
      }

      const attachmentMatch = path.match(/^\/api\/events\/([^/]+)\/attachment$/);
      if (attachmentMatch) {
        const id = decodeURIComponent(attachmentMatch[1]);
        const session = await requireAttachmentAuthentication(authService, supabaseTokenAuth, request);
        validateMutationOrigin(request, adminOrigins);
        // Supabase-authenticated production requests verify the event against the
        // Supabase events table through the caller's JWT (RLS stays in force).
        // The development cookie session keeps using the local repository.
        const event = supabaseEventLookup?.configured && session.accessToken
          ? await supabaseEventLookup.getEvent({ tenantId: session.tenantId || '', id, accessToken: session.accessToken })
          : await service.getEvent(session.tenantId || '', id);
        if (!attachmentStore) throw new StorageError();

        if (request.method === 'POST') {
          const file = await parseAttachmentBody(request, 11 * 1024 * 1024);
          const attachment = await attachmentStore.upload({
            tenantId: session.tenantId || '',
            eventId: event.id,
            ...file
          });
          return response(201, { attachment }, requestId, cors);
        }

        if (request.method === 'DELETE') {
          const parsed = await parseJsonBody(request, bodyLimit, requestId, cors);
          if (parsed.error) return parsed.error;
          const pathToDelete = parsed.value?.path || event.attachment?.path;
          const expectedPrefix = `tenants/${session.tenantId || ''}/events/${event.id}/`;
          if (pathToDelete && !pathToDelete.startsWith(expectedPrefix)) {
            throw new ValidationError('Attachment path is invalid.');
          }
          if (pathToDelete) await attachmentStore.delete({ path: pathToDelete });
          return response(204, {}, requestId, cors);
        }

        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.', requestId, cors);
      }

      const match = path.match(/^\/api\/events\/([^/]+)$/);
      if (match) {
        const id = decodeURIComponent(match[1]);
        const session = requireAuthentication(authService, request);
        if (request.method === 'GET') return response(200, { event: await service.getEvent(session.tenantId || '', id) }, requestId, cors);
        if (request.method === 'PATCH') {
          validateMutationOrigin(request, adminOrigins);
          await service.getEvent(session.tenantId || '', id);
          const parsed = await parseJsonBody(request, bodyLimit, requestId, cors);
          if (parsed.error) return parsed.error;
          return response(200, { event: await service.updateEvent(session.tenantId || '', id, parsed.value) }, requestId, cors);
        }
        if (request.method === 'DELETE') {
          validateMutationOrigin(request, adminOrigins);
          await service.deleteEvent(session.tenantId || '', id);
          return response(200, { ok: true }, requestId, cors);
        }
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.', requestId, cors);
      }

      return errorResponse(404, 'NOT_FOUND', 'Not found.', requestId, cors);
    } catch (error) {
      return mapError(error, requestId, cors);
    }
  };
}
