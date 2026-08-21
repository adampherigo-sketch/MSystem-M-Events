import { createServer } from 'node:http';
import { EventFileStore } from './event-file-store.mjs';
import { createApiRouter } from './api-router.mjs';

const HOST = process.env.M_EVENTS_HOST || '127.0.0.1';
const PORT = Number(process.env.M_EVENTS_PORT || 8787);
const store = new EventFileStore();
const route = createApiRouter({ store });

const server = createServer(async (request, response) => {
  try {
    const result = await route(request);
    response.writeHead(result.status, result.headers);
    response.end(result.body);
    console.log(`${request.method} ${request.url} ${result.status}`);
  } catch (error) {
    console.error(`M-Events API error for ${request.method} ${request.url}:`, error.message);
    response.writeHead(500, {
      'Content-Type': 'application/json; charset=utf-8'
    });
    response.end(JSON.stringify({ error: 'Development API error.' }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`M-Events Dev API listening on http://${HOST}:${PORT}`);
});
