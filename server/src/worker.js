import { fileURLToPath } from 'node:url';
import { Worker } from 'bullmq';
import { config } from './config.js';
import { createRedis } from './lib/redis.js';
import { QUEUE_NAME } from './lib/queue.js';
import { processDelivery, backoffStrategy } from './services/deliver.js';
import { query } from './db/pool.js';
import { migrate } from './db/migrate.js';

async function pruneOldEvents() {
  try {
    const r = await query(`DELETE FROM webhook_events WHERE received_at < now() - ($1 || ' days')::interval`, [String(config.retentionDays)]);
    if (r.rowCount) console.log(`[retention] deleted ${r.rowCount} events older than ${config.retentionDays}d`);
  } catch (err) {
    console.error('[retention] failed', err.message);
  }
}

export function startWorker() {
  const worker = new Worker(QUEUE_NAME, processDelivery, {
    connection: createRedis('worker'),
    concurrency: config.workerConcurrency,
    settings: { backoffStrategy },
    // Fewer idle Redis round-trips: matters on Upstash's free tier (command quota)
    drainDelay: 30,
    stalledInterval: 60_000,
  });
  worker.on('failed', (job, err) => console.log(`[worker] ${job?.data?.eventId} attempt ${job?.attemptsMade} failed: ${err.message}`));
  worker.on('error', (err) => console.error('[worker] error', err.message));

  pruneOldEvents();
  const timer = setInterval(pruneOldEvents, 60 * 60 * 1000);
  console.log(`[worker] listening on queue "${QUEUE_NAME}" (concurrency ${config.workerConcurrency})`);

  return async () => { clearInterval(timer); await worker.close(); };
}

// Standalone mode: `node src/worker.js`
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await migrate();
  const stop = startWorker();
  const shutdown = async () => { await stop(); process.exit(0); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
