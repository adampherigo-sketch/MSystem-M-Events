import { readFile } from 'node:fs/promises';
import { EventFileStore } from './event-file-store.mjs';
import { getServerConfig } from './config.mjs';
import { normalizeTenant, validateTenant } from './tenant-model.mjs';

function argument(name) {
  const prefix = `--${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length) || '';
}

const tenantId = argument('tenant-id');
const name = argument('name') || 'Pilot Tenant';
const slug = argument('slug') || tenantId.replace(/^tenant_/, '').toLowerCase();
if (!tenantId) {
  console.error('Migration requires --tenant-id=tenant_id.');
  process.exit(1);
}

const config = getServerConfig();
const source = new EventFileStore(config.dataFile, 1);
const target = new EventFileStore(config.dataFile, 2);
const sourceData = await source.read();
const tenant = normalizeTenant({ id: tenantId, name, slug });
const validation = validateTenant(tenant);
if (!validation.valid) {
  console.error(validation.errors.join('\n'));
  process.exit(1);
}

const migrated = {
  version: 2,
  tenants: [tenant],
  events: sourceData.events.map((event) => ({ ...event, tenantId }))
};
await target.atomicWrite(migrated, true, sourceData);
console.log(`Migrated ${migrated.events.length} events to ${tenant.slug}.`);
