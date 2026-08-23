import { EventFileStore } from './event-file-store.mjs';
import { getServerConfig } from './config.mjs';

const config = getServerConfig();
const store = new EventFileStore(config.dataFile);

try {
  const restored = await store.recoverFromBackup();
  console.log(`Restored ${restored.events.length} events from the development backup.`);
} catch (error) {
  console.error(`Recovery failed: ${error.message}`);
  process.exitCode = 1;
}
