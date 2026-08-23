import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const directory = await mkdtemp(join(tmpdir(), 'm-events-migration-'));
const file = join(directory, 'events.json');
const prior = {
  version: 1,
  events: [{ id: 'evt_legacy', title: 'Legacy', start: '2026-09-10', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', status: 'published' }]
};
await writeFile(file, JSON.stringify(prior));
const result = await new Promise((resolve) => {
  const child = spawn(process.execPath, ['server/migrate-data.mjs', '--tenant-id=tenant_pilot', '--name=Pilot', '--slug=pilot'], { cwd: process.cwd(), env: { ...process.env, M_EVENTS_DATA_FILE: file }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  child.on('exit', (code) => resolve({ code, output }));
});
assert.equal(result.code, 0);
const migrated = JSON.parse(await readFile(file, 'utf8'));
const backup = JSON.parse(await readFile(file.replace(/\.json$/, '.backup.json'), 'utf8'));
assert.equal(migrated.version, 2);
assert.equal(migrated.tenants[0].slug, 'pilot');
assert.equal(migrated.events[0].tenantId, 'tenant_pilot');
assert.equal(migrated.events[0].id, 'evt_legacy');
assert.equal(migrated.events[0].createdAt, prior.events[0].createdAt);
assert.deepEqual(backup, prior);
console.log('P2.5 migration tests passed');
