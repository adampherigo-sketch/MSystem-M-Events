import { readFile } from 'node:fs/promises';
import { getServerConfig } from '../config.mjs';
import { PostgresClient } from './postgres-client.mjs';

const config = getServerConfig();
if (config.storageDriver !== 'postgres') {
  throw new Error('Set M_EVENTS_STORAGE_DRIVER=postgres before importing JSON data.');
}

const sourceFile = process.argv.find((value) => value.startsWith('--file='))?.slice(7) || config.dataFile;
const dryRun = process.argv.includes('--dry-run');
const source = JSON.parse(await readFile(sourceFile, 'utf8'));
if (source.version !== 2 || !Array.isArray(source.tenants) || !Array.isArray(source.events)) {
  throw new Error('JSON import requires a valid version-2 tenant-aware store.');
}

const client = new PostgresClient({ databaseUrl: config.databaseUrl });
try {
  await client.check();
  if (dryRun) {
    console.log(`Dry run: ${source.tenants.length} tenants, ${source.events.length} events.`);
  } else {
    await client.transaction(async (connection) => {
      for (const tenant of source.tenants) {
        await connection.query(
          'INSERT INTO tenants (id, name, slug, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)',
          [tenant.id, tenant.name, tenant.slug, tenant.createdAt, tenant.updatedAt]
        );
      }
      for (const event of source.events) {
        await connection.query(
          `INSERT INTO events (id, tenant_id, title, description, start_value, end_value, all_day,
           location_name, location_address, category, registration_url, status, created_at, updated_at, published_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [event.id, event.tenantId, event.title, event.description, event.start, event.end, event.allDay,
            event.location?.name || '', event.location?.address || '', event.category || '',
            event.registrationUrl || '', event.status, event.createdAt, event.updatedAt, event.publishedAt]
        );
      }
    });
    console.log(`Imported ${source.tenants.length} tenants and ${source.events.length} events.`);
  }
} finally {
  await client.close();
}
