import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { getServerConfig } from '../../server/config.mjs';
import { EventService } from '../../server/event-service.mjs';
import { createApiRouter } from '../../server/api-router.mjs';
import { AuthService } from '../../server/auth/auth-service.mjs';
import { SupabaseTokenAuth } from '../../server/auth/supabase-token-auth.mjs';
import { createPersistence } from '../../server/persistence-factory.mjs';
import { SupabaseEventAttachmentStore } from '../../server/storage/event-attachments.mjs';
import { SupabaseEventLookup } from '../../server/supabase-event-lookup.mjs';

const config = getServerConfig(process.env);
const persistence = createPersistence(config);
const tenantRepository = persistence.tenantRepository;
const service = new EventService({ repository: persistence.repository });
const authService = new AuthService({
  username: config.adminUsername,
  password: config.adminPassword,
  tenantId: config.adminTenantId,
  ttlMs: config.sessionTtlMs
});
const attachmentStore = new SupabaseEventAttachmentStore({
  url: config.supabaseUrl,
  serviceRoleKey: config.supabaseServiceRoleKey,
  bucket: config.supabaseAttachmentsBucket
});
const supabaseTokenAuth = new SupabaseTokenAuth({
  url: config.supabaseUrl,
  publishableKey: config.supabasePublishableKey,
  tenantRepository
});
// Verifies Supabase-authenticated attachment requests against the Supabase
// events table. Uses the anon/publishable key + caller JWT only — never the
// Storage service-role key.
const supabaseEventLookup = new SupabaseEventLookup({
  url: config.supabaseUrl,
  publishableKey: config.supabasePublishableKey
});
const route = createApiRouter({
  service,
  bodyLimit: config.bodyLimit,
  adminOrigins: config.adminOrigins,
  authService,
  tenantRepository,
  attachmentStore,
  supabaseTokenAuth,
  supabaseEventLookup
});

function requestPath(path) {
  const functionPrefix = '/.netlify/functions/api';
  if (path.startsWith(functionPrefix)) return `/api${path.slice(functionPrefix.length)}`;
  return path.startsWith('/api') ? path : `/api${path}`;
}

function requestFromEvent(event) {
  const headers = Object.fromEntries(Object.entries(event.headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
  const body = event.body ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8') : Buffer.alloc(0);
  const request = Readable.from([body]);
  request.method = event.httpMethod || event.requestContext?.http?.method || 'GET';
  request.url = requestPath(event.path || '/api');
  request.headers = headers;
  return request;
}

export async function handler(event) {
  const result = await route(requestFromEvent(event), event.requestContext?.requestId || randomUUID());
  return {
    statusCode: result.status,
    headers: result.headers,
    body: result.body,
    isBase64Encoded: false
  };
}