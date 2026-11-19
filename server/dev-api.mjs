import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { getServerConfig } from './config.mjs';
import { EventService } from './event-service.mjs';
import { createApiRouter } from './api-router.mjs';
import { AuthService } from './auth/auth-service.mjs';
import { SupabaseTokenAuth } from './auth/supabase-token-auth.mjs';
import { createPersistence } from './persistence-factory.mjs';
import { SupabaseEventAttachmentStore } from './storage/event-attachments.mjs';
import { SupabaseEventLookup } from './supabase-event-lookup.mjs';

const config = getServerConfig();
const persistence = createPersistence(config);
const service = new EventService({ repository: persistence.repository });
const tenantRepository = persistence.tenantRepository;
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
// Only active when Supabase env vars are set (e.g. exercising the production
// attachment flow locally); otherwise the router falls back to service.getEvent.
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

if (persistence.store) await persistence.store.read();
if (persistence.client) await persistence.client.check();
if (config.adminTenantId) {
  await tenantRepository.getTenant(config.adminTenantId);
}

const server = createServer(async (request, response) => {
  const requestId = randomUUID();
  try {
    const result = await route(request, requestId);
    response.writeHead(result.status, result.headers);
    response.end(result.body);
    console.log(`${requestId} ${request.method} ${request.url} ${result.status}`);
  } catch (error) {
    console.error(`${requestId} M-Events API error for ${request.method} ${request.url}:`, error.message);
    response.writeHead(500, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Request-Id': requestId
    });
    response.end(JSON.stringify({
      error: {
        code: 'SERVER_ERROR',
        message: 'Development API error.'
      }
    }));
  }
});

server.listen(config.port, config.host, () => {
  console.log(`M-Events Dev API listening on http://${config.host}:${config.port}`);
});

function shutdown(signal) {
  console.log(`M-Events Dev API received ${signal}; shutting down.`);
  server.close(async () => {
    await persistence.client?.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
