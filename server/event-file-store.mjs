import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_STORE = {
  version: 1,
  events: []
};

export class EventFileStore {
  constructor(filePath = join(dirname(fileURLToPath(import.meta.url)), '..', '.data', 'm-events.json')) {
    this.filePath = filePath;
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
      await this.atomicWrite(DEFAULT_STORE);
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

    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.events)) {
      console.error(`M-Events data file has an invalid shape: ${this.filePath}`);
      throw new Error('Development data file is invalid.');
    }

    return parsed;
  }

  async update(mutator) {
    const operation = this.writeQueue.then(async () => {
      const store = await this.read();
      const nextStore = await mutator(store);
      await this.atomicWrite(nextStore);
      return nextStore;
    });

    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  async atomicWrite(store) {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, this.filePath);
  }
}
