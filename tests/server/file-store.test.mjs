import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventFileStore } from '../../server/event-file-store.mjs';

const directory = await mkdtemp(join(tmpdir(), 'm-events-store-'));
const filePath = join(directory, 'm-events.json');
const store = new EventFileStore(filePath);

assert.deepEqual(await store.read(), { version: 1, events: [] });
const created = await store.update((data) => ({ ...data, events: [{ id: 'one' }] }));
assert.equal(created.events.length, 1);
assert.deepEqual(JSON.parse(await readFile(filePath, 'utf8')).events, [{ id: 'one' }]);
assert.deepEqual(JSON.parse(await readFile(store.backupPath, 'utf8')).events, []);

await store.update((data) => ({ ...data, events: [...data.events, { id: 'two' }] }));
assert.deepEqual(JSON.parse(await readFile(store.backupPath, 'utf8')).events, [{ id: 'one' }]);

await writeFile(filePath, '{bad');
const malformedBefore = await readFile(filePath, 'utf8');
await assert.rejects(() => store.read(), /malformed/);
assert.equal(await readFile(filePath, 'utf8'), malformedBefore);

await writeFile(filePath, JSON.stringify({ version: 2, events: [] }));
await assert.rejects(() => store.read(), /unsupported/);
assert.deepEqual(JSON.parse(await readFile(store.backupPath, 'utf8')).events, [{ id: 'one' }]);

await writeFile(filePath, JSON.stringify({ version: 1, events: [] }));
const queued = await Promise.all([
  store.update((data) => ({ ...data, events: [...data.events, { id: 'a' }] })),
  store.update((data) => ({ ...data, events: [...data.events, { id: 'b' }] }))
]);
assert.equal(queued.at(-1).events.length, 2);

await writeFile(filePath, JSON.stringify({ version: 1, events: [{ id: 'recover-me' }] }));
await store.update((data) => ({ ...data, events: [{ id: 'new-state' }] }));
const recovered = await store.recoverFromBackup();
assert.deepEqual(recovered.events, [{ id: 'recover-me' }]);
assert.deepEqual(JSON.parse(await readFile(filePath, 'utf8')).events, [{ id: 'recover-me' }]);

const failureDirectory = await mkdtemp(join(tmpdir(), 'm-events-store-failure-'));
const failureStore = new EventFileStore(join(failureDirectory, 'm-events.json'));
let shouldFail = true;
const originalAtomicWrite = failureStore.atomicWrite.bind(failureStore);
failureStore.atomicWrite = async (...args) => {
  if (shouldFail) {
    shouldFail = false;
    throw new Error('simulated write failure');
  }
  return originalAtomicWrite(...args);
};
await assert.rejects(() => failureStore.update((data) => ({ ...data, events: [{ id: 'rejected' }] })));
const afterFailure = await failureStore.update((data) => ({ ...data, events: [{ id: 'recovered-queue' }] }));
assert.deepEqual(afterFailure.events, [{ id: 'recovered-queue' }]);

console.log('P2.3 file-store tests passed');
