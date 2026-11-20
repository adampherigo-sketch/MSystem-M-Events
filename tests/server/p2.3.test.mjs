import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { EventFileStore } from '../../server/event-file-store.mjs';

const tempDirectory = await mkdtemp(join(tmpdir(), 'm-events-p2.3-'));
const dataFile = join(tempDirectory, 'm-events.json');
const port = 18787;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/dev-api.mjs'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    M_EVENTS_PORT: String(port),
    M_EVENTS_DATA_FILE: dataFile,
    M_EVENTS_ADMIN_USERNAME: 'p2.3-admin',
    M_EVENTS_ADMIN_PASSWORD: 'p2.3-secret'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

process.on('exit', () => server.kill('SIGTERM'));

let serverOutput = '';
server.stdout.on('data', (chunk) => { serverOutput += chunk; });
server.stderr.on('data', (chunk) => { serverOutput += chunk; });
let sessionCookie = null;

async function request(path, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(sessionCookie ? { Cookie: sessionCookie } : {}),
      ...(options.headers || {})
    }
  });
}

async function waitForServer() {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      const response = await request('/api/health');
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Server did not start: ${serverOutput}`);
}

function jsonOptions(body, options = {}) {
  return {
    method: 'POST',
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    body: JSON.stringify(body)
  };
}

await waitForServer();

const login = await request('/api/auth/login', jsonOptions({ username: 'p2.3-admin', password: 'p2.3-secret' }));
assert.equal(login.status, 200);
sessionCookie = login.headers.get('set-cookie').split(';')[0];

const health = await request('/api/health');
assert.equal(health.status, 200);
assert.equal(health.headers.get('x-request-id')?.length > 0, true);
assert.equal(health.headers.get('cache-control'), 'no-store');
assert.deepEqual(await health.json(), { ok: true, service: 'm-events-dev-api' });

const initial = await request('/api/events');
assert.deepEqual((await initial.json()).events, []);
assert.equal(initial.headers.get('cache-control'), 'no-store');

const createdResponse = await request('/api/events', jsonOptions({
  title: 'Server Test Event',
  start: '2026-09-10T09:00',
  end: '2026-09-10T10:00',
  status: 'published'
}, { method: 'POST' }));
assert.equal(createdResponse.status, 201);
const created = (await createdResponse.json()).event;
assert.ok(created.id);
assert.equal(created.status, 'published');
const createdAt = created.createdAt;

const publicResponse = await request('/api/public/events');
const publicEvents = await publicResponse.json();
assert.equal(publicEvents.length, 1);
assert.deepEqual(Object.keys(publicEvents[0]).sort(), ['allDay', 'category', 'description', 'end', 'id', 'location', 'registrationUrl', 'start', 'title']);
assert.equal(publicResponse.headers.get('access-control-allow-origin'), '*');
assert.equal(publicResponse.headers.get('cache-control'), 'no-store');

const patchResponse = await request(`/api/events/${created.id}`, jsonOptions({
  title: 'Updated Server Event',
  id: 'attacker-id',
  createdAt: 'attacker-time'
}, { method: 'PATCH' }));
assert.equal(patchResponse.status, 200);
const patched = (await patchResponse.json()).event;
assert.equal(patched.id, created.id);
assert.equal(patched.createdAt, createdAt);
assert.equal(patched.title, 'Updated Server Event');

for (const body of [
  { title: '', start: '2026-09-10' },
  { title: 'Bad Range', start: '2026-09-10', end: '2026-09-09' },
  { title: 'Bad URL', start: '2026-09-10', registrationUrl: 'javascript:alert(1)' },
  { title: 'Bad Status', start: '2026-09-10', status: 'invalid' },
  { title: 'Bad All Day', start: '2026-09-10', allDay: 'yes' }
]) {
  const response = await request('/api/events', jsonOptions(body, { method: 'POST' }));
  assert.equal(response.status, 400);
}

const malformed = await request('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
assert.equal(malformed.status, 400);
const unsupported = await request('/api/events', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' });
assert.equal(unsupported.status, 415);
const oversized = await request('/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'x'.repeat(70000) }) });
assert.equal(oversized.status, 413);

for (const [method, path] of [['GET', '/api/events/not-real'], ['PATCH', '/api/events/not-real'], ['DELETE', '/api/events/not-real']]) {
  assert.equal((await request(path, { method })).status, 404);
}
assert.equal((await request('/api/events', { method: 'PUT' })).status, 405);
assert.equal((await request('/api/public/events', { method: 'POST' })).status, 405);
assert.equal((await request('/api/events', { method: 'OPTIONS', headers: { Origin: 'http://localhost:8080' } })).status, 204);
assert.equal((await request('/api/events', { method: 'OPTIONS', headers: { Origin: 'http://evil.test' } })).status, 403);

const concurrentCreates = await Promise.all(Array.from({ length: 5 }, (_, index) => request('/api/events', jsonOptions({ title: `Concurrent ${index}`, start: `2026-10-${String(index + 1).padStart(2, '0')}` }, { method: 'POST' }))));
assert.ok(concurrentCreates.every((response) => response.status === 201));
const afterConcurrent = (await (await request('/api/events')).json()).events;
assert.equal(afterConcurrent.length, 6);
const concurrentFile = await readFile(dataFile, 'utf8');
assert.doesNotThrow(() => JSON.parse(concurrentFile));

const deleted = await request(`/api/events/${created.id}`, { method: 'DELETE' });
assert.equal(deleted.status, 200);
assert.equal((await request(`/api/events/${created.id}`)).status, 404);

const store = new EventFileStore(dataFile);
await stat(store.backupPath);
const backup = JSON.parse(await readFile(store.backupPath, 'utf8'));
assert.equal(backup.events.length, 6);

server.kill('SIGTERM');
await new Promise((resolve) => server.once('exit', resolve));
console.log('P2.3 server tests passed');
