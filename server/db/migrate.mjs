import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getServerConfig } from '../config.mjs';
import { PostgresClient } from './postgres-client.mjs';

const config = getServerConfig();
if (config.storageDriver !== 'postgres') {
  throw new Error('Set M_EVENTS_STORAGE_DRIVER=postgres before running database migrations.');
}

const client = new PostgresClient({ databaseUrl: config.databaseUrl });
try {
  await client.query('CREATE TABLE IF NOT EXISTS m_events_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
  const directory = new URL('./migrations/', import.meta.url);
  const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort();

  for (const file of files) {
    const existing = await client.query('SELECT id FROM m_events_migrations WHERE id = $1', [file]);
    if (existing.rowCount) continue;
    const sql = await readFile(join(fileURLToPath(directory), file), 'utf8');
    await client.transaction(async (connection) => {
      await connection.query(sql);
      await connection.query('INSERT INTO m_events_migrations (id) VALUES ($1)', [file]);
    });
    console.log(`Applied ${file}`);
  }
} finally {
  await client.close();
}
