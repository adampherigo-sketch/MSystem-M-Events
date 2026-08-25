import { EventFileStore } from './event-file-store.mjs';
import { ServerEventRepository } from './event-repository.mjs';
import { TenantRepository } from './tenant-repository.mjs';
import { PostgresClient } from './db/postgres-client.mjs';
import { PostgresEventRepository } from './db/postgres-event-repository.mjs';
import { PostgresTenantRepository } from './db/postgres-tenant-repository.mjs';

export function createPersistence(config) {
  if (config.storageDriver === 'postgres') {
    const client = new PostgresClient({ databaseUrl: config.databaseUrl });
    return {
      client,
      store: null,
      repository: new PostgresEventRepository({ client }),
      tenantRepository: new PostgresTenantRepository({ client })
    };
  }

  const store = new EventFileStore(config.dataFile, config.adminTenantId ? 2 : 1);
  return {
    client: null,
    store,
    repository: new ServerEventRepository({ store }),
    tenantRepository: config.adminTenantId ? new TenantRepository({ store }) : null
  };
}
