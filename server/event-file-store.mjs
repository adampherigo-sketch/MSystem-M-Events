import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export class EventFileStore {
  constructor(filePath = join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'm-events.json'), version = 1) {
    this.filePath = filePath;
    this.backupPath = filePath.replace(/\.json$/, '.backup.json');
    this.version = version;
    this.defaultStore = version === 2
      ? { version: 2, tenants: [], events: [] }
      : { version: 1, events: [] };
    this.writeQueue = Promise.resolve();
  }

  async ensureFile() {
    try {
      await readFile(this.filePath, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }

      await mkdir(dirname(this.filePath), { recursive: true });
      await this.atomicWrite(this.defaultStore, false);
    }
  }

  async read() {
    await this.ensureFile();
    const raw = await readFile(this.filePath, 'utf8');
    let parsed;

    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      console.error(`M-Events data file is malformed: ${this.filePath}`);
      throw new Error('Development data file is malformed.', { cause: error });
    }

    if (!parsed || typeof parsed !== 'object' || parsed.version === undefined) {
      console.error(`M-Events data file is missing a supported version: ${this.filePath}`);
      throw new Error('Development data file is invalid.');
    }

    if (parsed.version !== this.version) {
      console.error(`M-Events data file version is unsupported: ${parsed.version}`);
      throw new Error('Development data file version is unsupported.');
    }

    if (!Array.isArray(parsed.events) || (this.version === 2 && !Array.isArray(parsed.tenants))) {
      console.error(`M-Events data file events value is invalid: ${this.filePath}`);
      throw new Error('Development data file is invalid.');
    }

    return parsed;
  }

  async update(mutator) {
    const operation = this.writeQueue.then(async () => {
      const store = await this.read();
      const nextStore = await mutator(store);
      await this.atomicWrite(nextStore, true, store);
      return nextStore;
    });

    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  async atomicWrite(store, createBackup = false, previousStore = null) {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
    if (createBackup && previousStore) {
      const backupTemporaryPath = `${this.backupPath}.${process.pid}.tmp`;
      await writeFile(backupTemporaryPath, `${JSON.stringify(previousStore, null, 2)}\n`, 'utf8');
      await rename(backupTemporaryPath, this.backupPath);
    }
    await rename(temporaryPath, this.filePath);
  }

  async recoverFromBackup() {
    const raw = await readFile(this.backupPath, 'utf8');
    const backup = JSON.parse(raw);
    if (!backup || backup.version !== this.version || !Array.isArray(backup.events) || (this.version === 2 && !Array.isArray(backup.tenants))) {
      throw new Error('Backup data file is invalid.');
    }
    await this.atomicWrite(backup, false);
    return backup;
  }
}
