import { config } from './config.js';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';
import { startWorker } from './worker.js';

await migrate();
const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[api] listening on :${config.port}  ingest base ${config.publicApiUrl}/hook/<slug>`);
});

// Free hosts (Render) don't offer free background workers, so the worker can run in-process
const stopWorker = config.runWorker ? startWorker() : null;

const shutdown = async () => {
  server.close();
  if (stopWorker) await stopWorker();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
