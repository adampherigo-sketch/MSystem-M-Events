import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const directory = await mkdtemp(join(tmpdir(), 'm-events-tenants-'));
const dataFile = join(directory, 'events.json');
const portA = 19000 + (process.pid % 500);
const portB = portA + 1;
const tenants = [
  { id: 'tenant_a', name: 'Tenant A', slug: 'tenant-a', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
  { id: 'tenant_b', name: 'Tenant B', slug: 'tenant-b', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
];
await writeFile(dataFile, JSON.stringify({ version: 2, tenants, events: [] }));

function start(port, tenantId, username) {
  const child = spawn(process.execPath, ['server/dev-api.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, M_EVENTS_PORT: String(port), M_EVENTS_DATA_FILE: dataFile, M_EVENTS_ADMIN_USERNAME: username, M_EVENTS_ADMIN_PASSWORD: 'secret', M_EVENTS_ADMIN_TENANT_ID: tenantId },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  process.on('exit', () => child.kill('SIGTERM'));
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  return { child, output: () => output };
}

async function ready(base) {
  for (let attempt = 0; attempt < 250; attempt += 1) {
    try { if ((await fetch(`${base}/api/health`)).ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Tenant API did not start.');
}

async function login(base, username) {
  const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'secret' }) });
  assert.equal(response.status, 200, await response.text());
  return response.headers.get('set-cookie').split(';')[0];
}

const a = start(portA, 'tenant_a', 'admin-a');
const b = start(portB, 'tenant_b', 'admin-b');
const baseA = `http://127.0.0.1:${portA}`;
const baseB = `http://127.0.0.1:${portB}`;
await ready(baseA); await ready(baseB);
const cookieA = await login(baseA, 'admin-a');
const cookieB = await login(baseB, 'admin-b');

const create = async (base, cookie, title, status = 'published', extra = {}) => fetch(`${base}/api/events`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ title, start: '2026-09-10', status, ...extra }) });
const eventA = (await (await create(baseA, cookieA, 'A Event', 'published', { tenantId: 'tenant_b' })).json()).event;
const eventB = (await (await create(baseB, cookieB, 'B Event')).json()).event;
assert.equal(eventA.tenantId, 'tenant_a');
assert.equal(eventB.tenantId, 'tenant_b');

const listA = (await (await fetch(`${baseA}/api/events`, { headers: { Cookie: cookieA } })).json()).events;
const listB = (await (await fetch(`${baseB}/api/events`, { headers: { Cookie: cookieB } })).json()).events;
assert.deepEqual(listA.map((event) => event.title), ['A Event']);
assert.deepEqual(listB.map((event) => event.title), ['B Event']);

for (const method of ['GET', 'PATCH', 'DELETE']) {
  const options = { method, headers: { Cookie: cookieA } };
  if (method === 'PATCH') {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify({ title: 'Cross Tenant Attack', tenantId: 'tenant_a' });
  }
  assert.equal((await fetch(`${baseA}/api/events/${eventB.id}`, options)).status, 404);
}
const unchangedB = (await (await fetch(`${baseB}/api/events/${eventB.id}`, { headers: { Cookie: cookieB } })).json()).event;
assert.equal(unchangedB.title, 'B Event');

const publicA = await (await fetch(`${baseA}/api/public/tenant-a/events`)).json();
const publicB = await (await fetch(`${baseB}/api/public/tenant-b/events`)).json();
assert.deepEqual(publicA.map((event) => event.title), ['A Event']);
assert.deepEqual(publicB.map((event) => event.title), ['B Event']);
assert.equal(Object.keys(publicA[0]).includes('tenantId'), false);
assert.equal((await fetch(`${baseA}/api/public/unknown/events`)).status, 404);
assert.equal((await fetch(`${baseA}/api/public/tenant-a/events`, { method: 'POST' })).status, 405);

const draft = (await (await create(baseA, cookieA, 'A Draft', 'draft')).json()).event;
assert.equal((await (await fetch(`${baseA}/api/public/tenant-a/events`)).json()).some((event) => event.id === draft.id), false);

for (const item of [a, b]) {
  item.child.kill('SIGTERM');
  await new Promise((resolve) => item.child.once('exit', resolve));
}
const stored = JSON.parse(await readFile(dataFile, 'utf8'));
assert.equal(stored.version, 2);
assert.equal(stored.events.length, 3);
console.log('P2.5 tenant isolation tests passed');
