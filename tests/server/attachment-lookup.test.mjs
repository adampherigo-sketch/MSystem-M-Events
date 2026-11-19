import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';

import { SupabaseEventLookup } from '../../server/supabase-event-lookup.mjs';
import { createApiRouter } from '../../server/api-router.mjs';
import { NotFoundError } from '../../server/errors.mjs';
import { projectPublicEvents } from '../../src/data/public-event-source.js';

const SERVICE_ROLE_SENTINEL = 'SERVICE-ROLE-KEY-MUST-NEVER-APPEAR';
const PUBLISHABLE_KEY = 'anon-publishable-key';
const SUPABASE_URL = 'https://project.supabase.co';

// ---------------------------------------------------------------------------
// Fixture: a fake Supabase REST endpoint backed by an in-memory events table.
// ---------------------------------------------------------------------------
const EVENTS = [
  {
    id: 'evt_1',
    tenant_id: 'pma-consulting',
    attachment: {
      name: 'old.png',
      type: 'image/png',
      url: 'https://project.supabase.co/storage/v1/object/public/event-attachments/tenants/pma-consulting/events/evt_1/old.png',
      path: 'tenants/pma-consulting/events/evt_1/old.png',
      size: 111
    }
  },
  { id: 'evt_2', tenant_id: 'other-tenant', attachment: null }
];

function makeSupabaseFetch({ status = 200, body } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });

    if (status !== 200) {
      return {
        ok: false,
        status,
        json: async () => ({ message: 'redacted upstream error', code: '500' })
      };
    }

    const parsed = new URL(url);
    const idFilter = parsed.searchParams.get('id')?.replace(/^eq\./, '');
    const tenantFilter = parsed.searchParams.get('tenant_id')?.replace(/^eq\./, '');
    const rows = EVENTS
      .filter((row) => row.id === idFilter && row.tenant_id === tenantFilter)
      .map((row) => ({ id: row.id, tenant_id: row.tenant_id, attachment: row.attachment }));

    return { ok: true, status: 200, json: async () => (body ?? rows) };
  };

  return { fetchImpl, calls };
}

// ---------------------------------------------------------------------------
// Part 1 — SupabaseEventLookup unit behaviour
// ---------------------------------------------------------------------------

// not configured without a URL / key
assert.equal(new SupabaseEventLookup({ url: '', publishableKey: '' }).configured, false);
assert.equal(new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: '' }).configured, false);
await assert.rejects(
  () => new SupabaseEventLookup({ url: '', publishableKey: '' }).getEvent({ tenantId: 't', id: 'e', accessToken: 'x' }),
  /not configured/
);

// authenticated user + correct tenant + existing event -> lookup succeeds
{
  const { fetchImpl, calls } = makeSupabaseFetch();
  const lookup = new SupabaseEventLookup({
    url: SUPABASE_URL,
    publishableKey: PUBLISHABLE_KEY,
    // A service-role key passed here must simply be ignored and never sent.
    serviceRoleKey: SERVICE_ROLE_SENTINEL,
    fetchImpl
  });

  const result = await lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_1', accessToken: 'caller-jwt' });
  assert.deepEqual(result, {
    id: 'evt_1',
    tenantId: 'pma-consulting',
    attachment: EVENTS[0].attachment
  });
  // attachment.path is preserved so replacement/removal cleanup still works
  assert.equal(result.attachment.path, 'tenants/pma-consulting/events/evt_1/old.png');

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.match(call.url, /\/rest\/v1\/events\?/);
  assert.match(call.url, /id=eq\.evt_1/);
  assert.match(call.url, /tenant_id=eq\.pma-consulting/);
  assert.match(call.url, /select=id%2Ctenant_id%2Cattachment/);
  assert.equal(call.options.headers.Authorization, 'Bearer caller-jwt');
  assert.equal(call.options.headers.apikey, PUBLISHABLE_KEY);
  // The service-role key is never used by the lookup.
  assert.doesNotMatch(JSON.stringify(call), new RegExp(SERVICE_ROLE_SENTINEL));
}

// event does not exist -> NotFoundError
{
  const { fetchImpl } = makeSupabaseFetch();
  const lookup = new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, fetchImpl });
  await assert.rejects(
    () => lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_missing', accessToken: 'caller-jwt' }),
    (error) => error instanceof NotFoundError && error.code === 'EVENT_NOT_FOUND'
  );
}

// wrong tenant -> rejected at the query boundary (fixture returns no rows)
{
  const { fetchImpl, calls } = makeSupabaseFetch();
  const lookup = new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, fetchImpl });
  await assert.rejects(
    () => lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_2', accessToken: 'caller-jwt' }),
    (error) => error instanceof NotFoundError
  );
  assert.match(calls[0].url, /tenant_id=eq\.pma-consulting/);
}

// defence in depth: even if RLS somehow returned a foreign row, the id/tenant
// re-check rejects it
{
  const { fetchImpl } = makeSupabaseFetch({ body: [{ id: 'evt_1', tenant_id: 'other-tenant', attachment: null }] });
  const lookup = new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, fetchImpl });
  await assert.rejects(
    () => lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_1', accessToken: 'caller-jwt' }),
    (error) => error instanceof NotFoundError
  );
}

// missing token -> AUTH_REQUIRED
{
  const { fetchImpl, calls } = makeSupabaseFetch();
  const lookup = new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, fetchImpl });
  await assert.rejects(
    () => lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_1', accessToken: '' }),
    (error) => error.code === 'AUTH_REQUIRED'
  );
  assert.equal(calls.length, 0);
}

// expired / invalid token -> Supabase REST 401 -> AUTH_REQUIRED
{
  const { fetchImpl } = makeSupabaseFetch({ status: 401 });
  const lookup = new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, fetchImpl });
  await assert.rejects(
    () => lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_1', accessToken: 'stale-jwt' }),
    (error) => error.code === 'AUTH_REQUIRED'
  );
}

// Supabase REST 403 -> authorization-safe NotFoundError
{
  const { fetchImpl } = makeSupabaseFetch({ status: 403 });
  const lookup = new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, fetchImpl });
  await assert.rejects(
    () => lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_1', accessToken: 'caller-jwt' }),
    (error) => error instanceof NotFoundError
  );
}

// Supabase REST 500 -> generic failure, no secrets in the message
{
  const { fetchImpl } = makeSupabaseFetch({ status: 500 });
  const lookup = new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, fetchImpl });
  await assert.rejects(
    () => lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_1', accessToken: 'caller-jwt' }),
    (error) => {
      assert.equal(error.message, 'Supabase event lookup failed.');
      assert.doesNotMatch(error.message, /jwt|apikey|anon|caller/i);
      return true;
    }
  );
}

// network failure / timeout -> generic failure
{
  const failing = async () => { throw new Error('ECONNRESET'); };
  const lookup = new SupabaseEventLookup({ url: SUPABASE_URL, publishableKey: PUBLISHABLE_KEY, fetchImpl: failing });
  await assert.rejects(
    () => lookup.getEvent({ tenantId: 'pma-consulting', id: 'evt_1', accessToken: 'caller-jwt' }),
    /Supabase event lookup failed\./
  );
}

// ---------------------------------------------------------------------------
// Part 2 — attachment route integration through createApiRouter
// ---------------------------------------------------------------------------
const ADMIN_ORIGIN = 'https://admin.example';

function makeRequest({ method = 'GET', url, headers = {}, body = Buffer.alloc(0) }) {
  const lower = {};
  for (const [key, value] of Object.entries(headers)) {
    lower[key.toLowerCase()] = value;
  }
  const request = Readable.from([Buffer.isBuffer(body) ? body : Buffer.from(body)]);
  request.method = method;
  request.url = url;
  request.headers = lower;
  return request;
}

function multipartBody(boundary, { filename = 'poster.png', type = 'image/png', data = Buffer.from('PNGBYTES') } = {}) {
  return Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);
}

function buildRouter(overrides = {}) {
  const serviceGetEventCalls = [];
  const uploadCalls = [];
  const deleteCalls = [];

  const service = {
    getEvent: async (tenantId, id) => {
      serviceGetEventCalls.push([tenantId, id]);
      if (overrides.serviceEvent === null) throw new NotFoundError();
      return overrides.serviceEvent ?? { id, tenantId, attachment: null };
    }
  };

  const attachmentStore = {
    upload: async (args) => {
      uploadCalls.push(args);
      return {
        name: args.name,
        type: args.type,
        url: `${SUPABASE_URL}/storage/v1/object/public/event-attachments/tenants/${args.tenantId}/events/${args.eventId}/new.png`,
        path: `tenants/${args.tenantId}/events/${args.eventId}/new.png`,
        size: args.size
      };
    },
    delete: async (args) => { deleteCalls.push(args); }
  };

  const authService = {
    authenticate: () => overrides.cookieSession ?? null
  };

  const supabaseTokenAuth = {
    authenticate: async () => overrides.tokenSession ?? null
  };

  const supabase = overrides.supabaseFetch ?? makeSupabaseFetch();
  const supabaseEventLookup = new SupabaseEventLookup({
    url: SUPABASE_URL,
    publishableKey: PUBLISHABLE_KEY,
    fetchImpl: supabase.fetchImpl
  });

  const route = createApiRouter({
    service,
    bodyLimit: 64 * 1024,
    adminOrigins: new Set([ADMIN_ORIGIN]),
    authService,
    attachmentStore,
    supabaseTokenAuth,
    supabaseEventLookup
  });

  return { route, serviceGetEventCalls, uploadCalls, deleteCalls, supabaseCalls: supabase.calls };
}

const TOKEN_SESSION = { tenantId: 'pma-consulting', accessToken: 'caller-jwt', userId: 'u1', username: 'admin@pma.test' };
const COOKIE_SESSION = { tenantId: 'dev-tenant', username: 'dev-admin' };

// Supabase-authenticated request: event verified via the lookup, upload proceeds
{
  const boundary = 'BOUND1';
  const harness = buildRouter({ tokenSession: TOKEN_SESSION });
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_1/attachment',
    headers: {
      Authorization: 'Bearer caller-jwt',
      Origin: ADMIN_ORIGIN,
      'Content-Type': `multipart/form-data; boundary=${boundary}`
    },
    body: multipartBody(boundary)
  }), 'req-1');

  assert.equal(result.status, 201);
  assert.equal(JSON.parse(result.body).attachment.path, 'tenants/pma-consulting/events/evt_1/new.png');
  assert.deepEqual(harness.uploadCalls[0].tenantId, 'pma-consulting');
  assert.deepEqual(harness.uploadCalls[0].eventId, 'evt_1');
  assert.equal(harness.serviceGetEventCalls.length, 0, 'local repository must not be consulted for a Supabase request');
  assert.equal(harness.supabaseCalls.length, 1);
  assert.equal(harness.supabaseCalls[0].options.headers.Authorization, 'Bearer caller-jwt');
}

// Supabase-authenticated request for a missing event: 404, no upload
{
  const boundary = 'BOUND2';
  const harness = buildRouter({ tokenSession: TOKEN_SESSION });
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_missing/attachment',
    headers: {
      Authorization: 'Bearer caller-jwt',
      Origin: ADMIN_ORIGIN,
      'Content-Type': `multipart/form-data; boundary=${boundary}`
    },
    body: multipartBody(boundary)
  }), 'req-2');

  assert.equal(result.status, 404);
  assert.equal(JSON.parse(result.body).error.code, 'EVENT_NOT_FOUND');
  assert.equal(harness.uploadCalls.length, 0);
}

// Wrong tenant: 404 through the query boundary, no upload
{
  const boundary = 'BOUND3';
  const harness = buildRouter({ tokenSession: { ...TOKEN_SESSION, tenantId: 'pma-consulting' } });
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_2/attachment', // evt_2 belongs to other-tenant
    headers: {
      Authorization: 'Bearer caller-jwt',
      Origin: ADMIN_ORIGIN,
      'Content-Type': `multipart/form-data; boundary=${boundary}`
    },
    body: multipartBody(boundary)
  }), 'req-3');

  assert.equal(result.status, 404);
  assert.equal(harness.uploadCalls.length, 0);
}

// Authorization header present but token invalid/expired: 401, lookup not reached
{
  const harness = buildRouter({ tokenSession: null });
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_1/attachment',
    headers: { Authorization: 'Bearer stale', Origin: ADMIN_ORIGIN, 'Content-Type': 'multipart/form-data; boundary=B' },
    body: multipartBody('B')
  }), 'req-4');

  assert.equal(result.status, 401);
  assert.equal(JSON.parse(result.body).error.code, 'AUTH_REQUIRED');
  assert.equal(harness.supabaseCalls.length, 0);
  assert.equal(harness.uploadCalls.length, 0);
}

// Supabase REST returns 401 during the lookup: 401
{
  const harness = buildRouter({ tokenSession: TOKEN_SESSION, supabaseFetch: makeSupabaseFetch({ status: 401 }) });
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_1/attachment',
    headers: { Authorization: 'Bearer caller-jwt', Origin: ADMIN_ORIGIN, 'Content-Type': 'multipart/form-data; boundary=B' },
    body: multipartBody('B')
  }), 'req-5');

  assert.equal(result.status, 401);
  assert.equal(harness.uploadCalls.length, 0);
}

// Supabase REST 500 during the lookup: safe server error, no secrets leaked
{
  const harness = buildRouter({ tokenSession: TOKEN_SESSION, supabaseFetch: makeSupabaseFetch({ status: 500 }) });
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_1/attachment',
    headers: { Authorization: 'Bearer caller-jwt', Origin: ADMIN_ORIGIN, 'Content-Type': 'multipart/form-data; boundary=B' },
    body: multipartBody('B')
  }), 'req-6');

  assert.equal(result.status, 500);
  assert.doesNotMatch(result.body, /caller-jwt|anon-publishable-key|apikey/i);
  assert.equal(harness.uploadCalls.length, 0);
}

// No authentication at all: 401
{
  const harness = buildRouter({});
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_1/attachment',
    headers: { Origin: ADMIN_ORIGIN, 'Content-Type': 'multipart/form-data; boundary=B' },
    body: multipartBody('B')
  }), 'req-7');

  assert.equal(result.status, 401);
  assert.equal(harness.supabaseCalls.length, 0);
}

// Development cookie session: keeps using service.getEvent, lookup untouched
{
  const boundary = 'BOUNDDEV';
  const harness = buildRouter({
    cookieSession: COOKIE_SESSION,
    serviceEvent: { id: 'evt_dev', tenantId: 'dev-tenant', attachment: null }
  });
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_dev/attachment',
    headers: { Origin: ADMIN_ORIGIN, 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: multipartBody(boundary)
  }), 'req-8');

  assert.equal(result.status, 201);
  assert.deepEqual(harness.serviceGetEventCalls, [['dev-tenant', 'evt_dev']]);
  assert.equal(harness.supabaseCalls.length, 0, 'Supabase lookup must not run for a cookie session');
  assert.equal(harness.uploadCalls[0].eventId, 'evt_dev');
}

// Development cookie session: DELETE cleanup still works via service.getEvent
{
  const harness = buildRouter({
    cookieSession: COOKIE_SESSION,
    serviceEvent: {
      id: 'evt_dev',
      tenantId: 'dev-tenant',
      attachment: { path: 'tenants/dev-tenant/events/evt_dev/old.png' }
    }
  });
  const result = await harness.route(makeRequest({
    method: 'DELETE',
    url: '/api/events/evt_dev/attachment',
    headers: { Origin: ADMIN_ORIGIN, 'Content-Type': 'application/json' },
    body: '{}'
  }), 'req-9');

  assert.equal(result.status, 204);
  assert.deepEqual(harness.deleteCalls, [{ path: 'tenants/dev-tenant/events/evt_dev/old.png' }]);
  assert.equal(harness.supabaseCalls.length, 0);
}

// Supabase session: DELETE uses the lookup's attachment.path for cleanup
{
  const harness = buildRouter({ tokenSession: TOKEN_SESSION });
  const result = await harness.route(makeRequest({
    method: 'DELETE',
    url: '/api/events/evt_1/attachment',
    headers: { Authorization: 'Bearer caller-jwt', Origin: ADMIN_ORIGIN, 'Content-Type': 'application/json' },
    body: '{}'
  }), 'req-10');

  assert.equal(result.status, 204);
  assert.deepEqual(harness.deleteCalls, [{ path: 'tenants/pma-consulting/events/evt_1/old.png' }]);
}

// Supabase session: DELETE with a traversal path is still rejected
{
  const harness = buildRouter({ tokenSession: TOKEN_SESSION });
  const result = await harness.route(makeRequest({
    method: 'DELETE',
    url: '/api/events/evt_1/attachment',
    headers: { Authorization: 'Bearer caller-jwt', Origin: ADMIN_ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: 'tenants/other/events/x/hack.png' })
  }), 'req-11');

  assert.equal(result.status, 400);
  assert.equal(harness.deleteCalls.length, 0);
}

// Disallowed origin: mutation rejected before any lookup
{
  const harness = buildRouter({ tokenSession: TOKEN_SESSION });
  const result = await harness.route(makeRequest({
    method: 'POST',
    url: '/api/events/evt_1/attachment',
    headers: { Authorization: 'Bearer caller-jwt', Origin: 'https://evil.example', 'Content-Type': 'multipart/form-data; boundary=B' },
    body: multipartBody('B')
  }), 'req-12');

  assert.equal(result.status, 403);
  assert.equal(harness.supabaseCalls.length, 0);
  assert.equal(harness.uploadCalls.length, 0);
}

// ---------------------------------------------------------------------------
// Part 3 — no service-role key in browser code / public projection
// ---------------------------------------------------------------------------

// Public projection never exposes the internal Storage path
{
  const projected = projectPublicEvents([
    {
      id: 'evt_1',
      status: 'published',
      title: 'Launch',
      start: '2026-09-10T19:00',
      attachment: {
        name: 'poster.png',
        type: 'image/png',
        url: 'https://project.supabase.co/storage/v1/object/public/event-attachments/tenants/pma-consulting/events/evt_1/poster.png',
        path: 'tenants/pma-consulting/events/evt_1/poster.png',
        size: 2048
      }
    }
  ]);
  assert.equal(projected.length, 1);
  assert.deepEqual(Object.keys(projected[0].attachment).sort(), ['name', 'type', 'url']);
  assert.equal('path' in projected[0].attachment, false);
}

// The client attachment upload service never references the service-role key.
{
  const clientSource = await readFile(new URL('../../src/data/event-attachment-upload-service.js', import.meta.url), 'utf8');
  assert.doesNotMatch(clientSource, /service[_-]?role/i);
  assert.doesNotMatch(clientSource, /SUPABASE_SERVICE_ROLE/i);
}

// The server entrypoints construct the lookup with the publishable key, not the
// service-role key.
for (const entry of ['../../netlify/functions/api.mjs', '../../server/dev-api.mjs']) {
  const source = await readFile(new URL(entry, import.meta.url), 'utf8');
  const construction = source.match(/new SupabaseEventLookup\(\{[\s\S]*?\}\)/);
  assert.ok(construction, `${entry} constructs SupabaseEventLookup`);
  assert.match(construction[0], /supabasePublishableKey/);
  assert.doesNotMatch(construction[0], /serviceRoleKey|supabaseServiceRoleKey/i);
}

console.log('attachment lookup + route integration tests passed');
