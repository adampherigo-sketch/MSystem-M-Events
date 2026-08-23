import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { getServerConfig } from './config.mjs';
import { EventFileStore } from './event-file-store.mjs';
import { ServerEventRepository } from './event-repository.mjs';
import { EventService } from './event-service.mjs';
import { TenantRepository } from './tenant-repository.mjs';
import { createApiRouter } from './api-router.mjs';
import { AuthService } from './auth/auth-service.mjs';

const config = getServerConfig();
const store = new EventFileStore(config.dataFile, config.adminTenantId ? 2 : 1);
const repository = new ServerEventRepository({ store });
const service = new EventService({ repository });
const tenantRepository = config.adminTenantId ? new TenantRepository({ store }) : null;
const authService = new AuthService({
  username: config.adminUsername,
  password: config.adminPassword,
  tenantId: config.adminTenantId,
  ttlMs: config.sessionTtlMs
});
const route = createApiRouter({
  service,
  bodyLimit: config.bodyLimit,
  adminOrigins: config.adminOrigins,
  authService,
  tenantRepository
});

await store.read();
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
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
