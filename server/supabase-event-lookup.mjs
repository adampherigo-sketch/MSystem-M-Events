import { NotFoundError } from './errors.mjs';

/**
 * Verifies that an event exists for the authenticated tenant by querying the
 * production Supabase `events` table through PostgREST.
 *
 * The browser admin performs event CRUD directly against Supabase REST, so the
 * server's own EventService repository (JSON file / Postgres) never sees those
 * rows. When an attachment request authenticates with a Supabase access token,
 * the attachment endpoint's existence/ownership check must run against the same
 * Supabase table — using the *caller's* JWT so row-level security stays part of
 * the authorization boundary.
 *
 * This never uses or exposes the Storage service-role key. It authenticates with
 * the anon/publishable key plus the caller's bearer token, exactly like the
 * browser would.
 */
export class SupabaseEventLookup {
  constructor({
    url,
    publishableKey,
    timeoutMs = 10000,
    fetchImpl = globalThis.fetch?.bind(globalThis)
  } = {}) {
    this.url = url ? new URL(url).href.replace(/\/$/, '') : '';
    this.publishableKey = publishableKey || '';
    this.timeoutMs = timeoutMs;
    this.fetchImpl = typeof fetchImpl === 'function' ? fetchImpl : null;
  }

  get configured() {
    return Boolean(this.url && this.publishableKey && this.fetchImpl);
  }

  /**
   * @returns {Promise<{ id: string, tenantId: string, attachment: object|null }>}
   * @throws {NotFoundError} event missing or not visible to this tenant
   * @throws {Error & { code: 'AUTH_REQUIRED' }} missing/expired/invalid caller token
   * @throws {Error} Supabase REST failure (message carries no secrets)
   */
  async getEvent({ tenantId, id, accessToken } = {}) {
    if (!this.configured) {
      throw new Error('Supabase event lookup is not configured.');
    }

    if (!accessToken) {
      throw authRequired();
    }

    if (!tenantId || !id) {
      throw new NotFoundError();
    }

    const endpoint = new URL(`${this.url}/rest/v1/events`);
    endpoint.search = new URLSearchParams({
      select: 'id,tenant_id,attachment',
      id: `eq.${id}`,
      tenant_id: `eq.${tenantId}`,
      limit: '1'
    }).toString();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let restResponse;
    try {
      restResponse = await this.fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          apikey: this.publishableKey,
          Authorization: `Bearer ${accessToken}`
        },
        signal: controller.signal
      });
    } catch (error) {
      logLookupFailure({ reason: error?.name === 'AbortError' ? 'timeout' : 'network' });
      throw new Error('Supabase event lookup failed.');
    } finally {
      clearTimeout(timer);
    }

    if (restResponse.status === 401) {
      throw authRequired();
    }

    if (!restResponse.ok) {
      logLookupFailure({ status: restResponse.status });
      // 403 is treated as "not visible to this caller" so the response stays
      // authorization-safe; anything else is an upstream failure.
      if (restResponse.status === 403) {
        throw new NotFoundError();
      }
      throw new Error('Supabase event lookup failed.');
    }

    let rows;
    try {
      rows = await restResponse.json();
    } catch {
      logLookupFailure({ reason: 'invalid-json' });
      throw new Error('Supabase event lookup failed.');
    }

    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || row.id !== id || row.tenant_id !== tenantId) {
      throw new NotFoundError();
    }

    return {
      id: row.id,
      tenantId: row.tenant_id,
      attachment: row.attachment || null
    };
  }
}

function authRequired() {
  const error = new Error('Authentication required.');
  error.code = 'AUTH_REQUIRED';
  return error;
}

function logLookupFailure(detail) {
  if (globalThis.console && typeof globalThis.console.error === 'function') {
    globalThis.console.error('[M-Events] Supabase event lookup failed', detail);
  }
}
