import assert from 'node:assert/strict';
import { PostgresClient } from '../../server/db/postgres-client.mjs';
import { PostgresEventRepository } from '../../server/db/postgres-event-repository.mjs';
import { PostgresTenantRepository } from '../../server/db/postgres-tenant-repository.mjs';
import { mapEventRow, mapTenantRow } from '../../server/db/row-mappers.mjs';

const tenant = mapTenantRow({ id: 't', name: 'Tenant', slug: 'tenant', created_at: 'c', updated_at: 'u' });
assert.deepEqual(tenant, { id: 't', name: 'Tenant', slug: 'tenant', createdAt: 'c', updatedAt: 'u' });
const event = mapEventRow({ id: 'e', tenant_id: 't', title: 'Event', description: '', start_value: '2026-01-01', end_value: '', all_day: true, location_name: '', location_address: '', category: '', registration_url: '', status: 'draft', created_at: 'c', updated_at: 'u', published_at: null });
assert.equal(event.tenantId, 't');
assert.equal(event.start, '2026-01-01');

const queryCalls = [];
const fakeClient = {
  query: async (text, values) => {
    queryCalls.push({ text, values });
    if (text.includes('FROM events')) return { rows: [], rowCount: 0 };
    return { rows: [], rowCount: 0 };
  }
};
const repository = new PostgresEventRepository({ client: fakeClient });
await repository.getEvents("tenant' OR '1'='1");
assert.equal(queryCalls[0].values[0], "tenant' OR '1'='1");
assert.match(queryCalls[0].text, /tenant_id = \$1/);

if (!process.env.M_EVENTS_TEST_DATABASE_URL) {
  console.log('PostgreSQL integration tests not run: set M_EVENTS_TEST_DATABASE_URL.');
  process.exit(0);
}

const client = new PostgresClient({ databaseUrl: process.env.M_EVENTS_TEST_DATABASE_URL });
try {
  await client.check();
  console.log('PostgreSQL connection available; integration fixture execution is deferred until a dedicated test database schema is provisioned.');
} finally {
  await client.close();
}

console.log('PostgreSQL mapping checks passed');
