import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const directory = await mkdtemp(join(tmpdir(), 'm-events-auth-'));
const port = 18888;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/dev-api.mjs'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    M_EVENTS_PORT: String(port),
    M_EVENTS_DATA_FILE: join(directory, 'events.json'),
    M_EVENTS_ADMIN_USERNAME: 'pilot-admin',
    M_EVENTS_ADMIN_PASSWORD: 'pilot-secret',
    M_EVENTS_SESSION_TTL: '1'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

process.on('exit', () => server.kill('SIGTERM'));

let output = '';
server.stdout.on('data', (chunk) => { output += chunk; });
server.stderr.on('data', (chunk) => { output += chunk; });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
for (let attempt = 0; attempt < 250; attempt += 1) {
  try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {}
  await wait(20);
}

const json = (value, method = 'POST', headers = {}) => ({ method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(value) });
const unauthenticated = await fetch(`${base}/api/events`);
assert.equal(unauthenticated.status, 401);
assert.equal((await unauthenticated.json()).error.code, 'AUTH_REQUIRED');
const publicBeforeLogin = await fetch(`${base}/api/public/events`);
assert.equal(publicBeforeLogin.status, 200);
assert.equal(publicBeforeLogin.headers.get('access-control-allow-origin'), '*');
assert.equal(publicBeforeLogin.headers.get('set-cookie'), null);

const wrong = await fetch(`${base}/api/auth/login`, json({ username: 'pilot-admin', password: 'wrong' }, 'POST', { Origin: 'http://localhost:8080' }));
assert.equal(wrong.status, 401);
assert.equal((await wrong.json()).error.message, 'Unable to sign in.');

const login = await fetch(`${base}/api/auth/login`, json({ username: 'pilot-admin', password: 'pilot-secret' }, 'POST', { Origin: 'http://localhost:8080' }));
assert.equal(login.status, 200);
assert.equal(login.headers.get('access-control-allow-origin'), 'http://localhost:8080');
assert.equal(login.headers.get('access-control-allow-credentials'), 'true');
const cookie = login.headers.get('set-cookie');
assert.match(cookie, /HttpOnly/);
assert.match(cookie, /SameSite=Lax/);
assert.match(cookie, /Path=\//);
assert.doesNotMatch(cookie, /pilot-secret/);
let sessionCookie = cookie.split(';')[0];

const session = await fetch(`${base}/api/auth/session`, { headers: { Cookie: sessionCookie } });
assert.deepEqual(await session.json(), { authenticated: true, user: { username: 'pilot-admin' } });
assert.equal((await fetch(`${base}/api/events`, { headers: { Cookie: sessionCookie } })).status, 200);
await wait(1100);
assert.equal((await fetch(`${base}/api/events`, { headers: { Cookie: sessionCookie } })).status, 401);

const refreshedLogin = await fetch(`${base}/api/auth/login`, json({ username: 'pilot-admin', password: 'pilot-secret' }));
assert.equal(refreshedLogin.status, 200);
const refreshedCookie = refreshedLogin.headers.get('set-cookie');
assert.notEqual(refreshedCookie.split(';')[0], sessionCookie);
sessionCookie = refreshedCookie.split(';')[0];

const created = await fetch(`${base}/api/events`, json({ title: 'Auth Event', start: '2026-09-10', status: 'draft' }, 'POST', { Cookie: sessionCookie, Origin: 'http://localhost:8080' }));
assert.equal(created.status, 201);
const createdEvent = (await created.json()).event;

const wrongOrigin = await fetch(`${base}/api/events/${createdEvent.id}`, json({ title: 'Blocked' }, 'PATCH', { Cookie: sessionCookie, Origin: 'http://evil.test' }));
assert.equal(wrongOrigin.status, 403);
const logout = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: sessionCookie, Origin: 'http://localhost:8080' } });
assert.equal(logout.status, 200);
assert.equal((await fetch(`${base}/api/events`, { headers: { Cookie: sessionCookie } })).status, 401);
assert.deepEqual(await (await fetch(`${base}/api/auth/session`, { headers: { Cookie: sessionCookie } })).json(), { authenticated: false });

const throttled = [];
for (let index = 0; index < 6; index += 1) {
  throttled.push((await fetch(`${base}/api/auth/login`, json({ username: 'throttle', password: 'wrong' }))).status);
}
assert.ok(throttled.slice(4).every((status) => status === 401));

server.kill('SIGTERM');
await new Promise((resolve) => server.once('exit', resolve));

const restarted = spawn(process.execPath, ['server/dev-api.mjs'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    M_EVENTS_PORT: String(port),
    M_EVENTS_DATA_FILE: join(directory, 'events.json'),
    M_EVENTS_ADMIN_USERNAME: 'pilot-admin',
    M_EVENTS_ADMIN_PASSWORD: 'pilot-secret'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
process.on('exit', () => restarted.kill('SIGTERM'));
for (let attempt = 0; attempt < 250; attempt += 1) {
  try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {}
  await wait(20);
}
assert.equal((await fetch(`${base}/api/events`, { headers: { Cookie: sessionCookie } })).status, 401);
restarted.kill('SIGTERM');
await new Promise((resolve) => restarted.once('exit', resolve));
console.log(`P2.4 auth tests passed; throttle statuses ${throttled.join(',')}; logsContainPassword=${output.includes('pilot-secret')}`);
