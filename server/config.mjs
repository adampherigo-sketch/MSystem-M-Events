import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Netlify bundles functions to CommonJS, where import.meta.url is undefined.
// Resolving it at module load crashed the function with "TypeError: Invalid URL",
// so fall back to the working directory when it isn't available.
function resolveProjectDirectory() {
  try {
    if (import.meta.url) {
      return join(fileURLToPath(new URL('.', import.meta.url)), '..');
    }
  } catch {}
  return process.cwd();
}

const projectDirectory = resolveProjectDirectory();

function positiveInteger(value, fallback, name) {
  const parsed = Number(value || fallback);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return parsed;
}

function durationMilliseconds(value, fallback) {
  const parsed = Number(value || fallback);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error('M_EVENTS_SESSION_TTL must be a positive duration in seconds.');
  }
  return parsed * 1000;
}

function developmentOrigins(value) {
  if (!value) {
    return new Set([
      'http://localhost:8080',
      'http://127.0.0.1:8080',
      'http://localhost:8081',
      'http://127.0.0.1:8081'
    ]);
  }

  return new Set(value.split(',').map((origin) => origin.trim()).filter(Boolean));
}

export function getServerConfig(env = process.env) {
  const host = env.M_EVENTS_HOST || '127.0.0.1';
  if (host === '0.0.0.0') {
    throw new Error('M_EVENTS_HOST must not default to 0.0.0.0 for the unauthenticated development API.');
  }

  const storageDriver = env.M_EVENTS_STORAGE_DRIVER || 'json';
  if (!['json', 'postgres'].includes(storageDriver)) {
    throw new Error('M_EVENTS_STORAGE_DRIVER must be json or postgres.');
  }

  if (storageDriver === 'postgres' && !env.M_EVENTS_DATABASE_URL) {
    throw new Error('M_EVENTS_DATABASE_URL is required for PostgreSQL storage.');
  }

  if (storageDriver === 'postgres' && !env.M_EVENTS_ADMIN_TENANT_ID) {
    throw new Error('M_EVENTS_ADMIN_TENANT_ID is required for PostgreSQL storage.');
  }

  return {
    host,
    port: positiveInteger(env.M_EVENTS_PORT, 8787, 'M_EVENTS_PORT'),
    dataFile: env.M_EVENTS_DATA_FILE || join(projectDirectory, '.data', 'm-events.json'),
    bodyLimit: positiveInteger(env.M_EVENTS_BODY_LIMIT, 64 * 1024, 'M_EVENTS_BODY_LIMIT'),
    adminOrigins: developmentOrigins(env.M_EVENTS_ADMIN_ORIGINS),
    adminUsername: env.M_EVENTS_ADMIN_USERNAME || '',
    adminPassword: env.M_EVENTS_ADMIN_PASSWORD || '',
    adminTenantId: env.M_EVENTS_ADMIN_TENANT_ID || '',
    sessionTtlMs: durationMilliseconds(env.M_EVENTS_SESSION_TTL, 8 * 60 * 60),
    storageDriver,
    databaseUrl: env.M_EVENTS_DATABASE_URL || '',
    testDatabaseUrl: env.M_EVENTS_TEST_DATABASE_URL || '',
    supabaseUrl: env.M_EVENTS_SUPABASE_URL || '',
    supabasePublishableKey: env.M_EVENTS_SUPABASE_PUBLISHABLE_KEY || '',
    supabaseServiceRoleKey: env.M_EVENTS_SUPABASE_SERVICE_ROLE_KEY || '',
    supabaseAttachmentsBucket: env.M_EVENTS_SUPABASE_ATTACHMENTS_BUCKET || 'event-attachments'
  };
}
